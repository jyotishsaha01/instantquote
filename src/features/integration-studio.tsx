"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Activity, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight, ExternalLink, Globe2, Link2, Monitor, Share2, ShieldCheck, Zap } from "lucide-react";
import { connectionProof, quoteIntegrationPath, websiteAddress, websitePlatforms, wordpressPlatform,
  type WebsiteHealthResult, type WebsiteInstallation, type WebsiteMethod, type WebsitePlatform, type WebsiteStep } from "../domain/website-integration";
import { IntegrationHealth } from "./integration-health";
import type { GeneratorSharing } from "../domain/generator-sharing";
import { GeneratorShareCard } from "./generator-share-card";
import type { QuoteFormSummary } from "../domain/quote-publication";
import type { QuotationPopupPreview } from "../domain/quotation-popup";
import { QuotationPopupCustomizer } from "./quotation-popup-customizer";
import { CopyPublicLink } from "./copy-public-link";
import { saveSetupCheck } from "./guided-setup";

type Screen = "entry" | "share" | "method" | "address" | "platform" | "install" | "authorize" | "placement" | "verify" | "saved" | "health";

async function readInstallations(endpoint: string, form: string, signal?: AbortSignal): Promise<WebsiteInstallation[]> {
  const response = await fetch(`${endpoint}?form=${form}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Saved installations couldn’t be loaded. Your published link is still available.");
  return response.json();
}

export function IntegrationStudio({ workspace, business, website: businessWebsite, form, forms, canManage, preview, share }: {
  workspace: string; business: string; website?: string; form: QuoteFormSummary; forms: QuoteFormSummary[]; canManage: boolean; preview?: QuotationPopupPreview; share?: GeneratorSharing;
}) {
  const endpoint = `/api/workspaces/${workspace}/website-integrations`;
  const hosted = quoteIntegrationPath(form.slug, "button");
  const embed = quoteIntegrationPath(form.slug, "inline");
  const [origin, setOrigin] = useState("");
  const [screen, setScreen] = useState<Screen>("entry");
  const [freshPublication, setFreshPublication] = useState(false);
  const [method, setMethod] = useState<WebsiteMethod>("button");
  const [website, setWebsite] = useState(businessWebsite ?? "");
  const [page, setPage] = useState("");
  const [platform, setPlatform] = useState<WebsitePlatform>("unknown");
  const [detected, setDetected] = useState<WebsitePlatform>("unknown");
  const [correcting, setCorrecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [challenge, setChallenge] = useState("");
  const [approved, setApproved] = useState(false);
  const [record, setRecord] = useState<WebsiteInstallation | null>(null);
  const [installations, setInstallations] = useState<WebsiteInstallation[]>([]);
  const [healthInstallation, setHealthInstallation] = useState("");
  const [hostedHealth, setHostedHealth] = useState<WebsiteHealthResult | null>(null);
  const site = websiteAddress(website);
  const wordpress = wordpressPlatform(platform);
  const connected = Boolean(record?.connected_at);
  const live = form.publishedVersion !== null;
  const wordpressAdmin = site && wordpress ? new URL("wp-admin/", site.origin + site.pathname.replace(/\/?$/, "/")).href : "";

  useEffect(() => {
    setOrigin(window.location.origin);
    const params = new URLSearchParams(window.location.search);
    if (canManage && params.get("health") === "1") setScreen("health");
    else if (live && params.get("share") === "1") setScreen("share");
    if (!canManage) return;
    setFreshPublication(params.get("published") === "1");
    const incomingChallenge = params.get("connect");
    const incomingSite = websiteAddress(params.get("site"));
    if (live && incomingChallenge && connectionProof.test(incomingChallenge) && incomingSite?.protocol === "https:") {
      setChallenge(incomingChallenge);
      setWebsite(incomingSite.href);
      setPlatform("wordpress");
      setMethod("inline");
      setScreen("authorize");
    }
    const controller = new AbortController();
    void readInstallations(endpoint, form.id, controller.signal)
      .then(setInstallations)
      .catch(() => { if (!controller.signal.aborted) setError("Saved installations couldn’t be loaded. Your published link is still available."); });
    return () => controller.abort();
  }, [endpoint, form.id, canManage, live]);

  useEffect(() => {
    if (screen !== "health" || !canManage) return;
    const controller = new AbortController();
    fetch(`${endpoint}?form=${form.id}&scope=hosted`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then((stored: WebsiteHealthResult | null) => setHostedHealth((current) => current ?? stored))
      .catch(() => { /* The check button remains available if prior results could not be fetched. */ });
    return () => controller.abort();
  }, [canManage, endpoint, form.id, screen]);

  function go(next: Screen) {
    setError("");
    setFreshPublication(false);
    setScreen(next);
    requestAnimationFrame(() => {
      const heading = document.getElementById("integration-heading");
      const mobile = window.matchMedia("(max-width: 720px)").matches;
      heading?.focus({ preventScroll: mobile });
      if (mobile) heading?.closest(".integration-studio")?.scrollIntoView({ block: "start" });
    });
  }

  async function action<T>(input: Record<string, unknown>): Promise<T> {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, form: form.id }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Website setup couldn’t be updated.");
    return result;
  }

  async function run(work: () => Promise<void>, propagateError = false) {
    setBusy(true);
    setError("");
    try { await work(); }
    catch (issue) {
      setError(issue instanceof Error ? issue.message : "Try again or share your link directly.");
      if (propagateError) throw issue;
    }
    finally { setBusy(false); }
  }

  function update(next: WebsiteInstallation) {
    setRecord(next);
    setInstallations((list) => [next, ...list.filter(({ id }) => id !== next.id)]);
  }

  async function save(step: WebsiteStep, choices: { website?: string; platform?: WebsitePlatform; method?: WebsiteMethod } = {}) {
    const next = await action<WebsiteInstallation>({ action: "save", id: record?.id, website, platform, method, step, ...choices });
    update(next);
    return next;
  }

  async function detect(event: FormEvent) {
    event.preventDefault();
    if (!site) { setError("Enter a public website address, such as www.yourbusiness.com."); return; }
    await run(async () => {
      const result = await action<{ platform: WebsitePlatform; website?: string }>({ action: "detect", website: site.href });
      const address = result.website || site.href;
      await save("platform", { website: address, platform: result.platform });
      setWebsite(address);
      setPage(address);
      setDetected(result.platform);
      setPlatform(result.platform);
      setCorrecting(result.platform === "unknown");
      go("platform");
    });
  }

  function resume(item: WebsiteInstallation) {
    setChallenge("");
    setApproved(false);
    setRecord(item);
    setWebsite(item.website);
    setPage(item.page_url ?? item.website);
    setPlatform(item.platform);
    setDetected(item.platform);
    setCorrecting(item.platform === "unknown");
    setMethod(item.method);
    go(item.step);
  }

  function restart() {
    setRecord(null);
    setPage("");
    setWebsite(businessWebsite ?? "");
    setMethod("button");
    setPlatform("unknown");
    setDetected("unknown");
    setChallenge("");
    setApproved(false);
    go("method");
  }

  const markCopied = () => {
    if (form.publishedVersion && canManage) void saveSetupCheck(workspace, form.id, "share", form.publishedVersion).catch(() => undefined);
  };
  const shareLink = hosted + "?via=shared";
  const copyLink = <CopyPublicLink path={shareLink} label="Copy link" onCopied={markCopied} />;
  const buttonLink = hosted + "?via=button";
  const directLink = <div className="integration-url"><span>{origin + shareLink}</span>{copyLink}</div>;
  const back = (next: Screen) => <button className="text-link" type="button" disabled={busy} onClick={() => go(next)}><ArrowLeft size={16} /> Back</button>;
  const primary = (label: string, task: () => void, disabled = false) => <button type="button" className="button button-primary"
    disabled={busy || disabled} onClick={task}>{label}<ArrowRight size={16} aria-hidden="true" /></button>;
  const shareDirectly = <button className="text-link" type="button" disabled={busy} onClick={() => go("share")}>Share my quotation directly</button>;
  const finishLater = <button className="text-link" type="button" disabled={busy} onClick={() => {
    if (!site) { setError("Enter the website address to save this installation."); return; }
    void run(async () => {
      await save(screen === "verify" ? "verify" : screen === "install" || screen === "authorize" || screen === "placement" ? "install" : "platform");
      go("saved");
    });
  }}>Save and finish later</button>;
  const beginVerify = () => void run(async () => {
    const saved = await save("verify");
    const target = websiteAddress(page) ?? websiteAddress(saved.website);
    if (!target) return;
    setPage(target.href);
    go("verify");
    update(await action<WebsiteInstallation>({ action: "verify", id: saved.id, page: target.href }));
  });
  function openHealth(item?: WebsiteInstallation) {
    setHealthInstallation(item?.id ?? "");
    go("health");
  }
  const checkHealth = (item?: WebsiteInstallation) => void run(async () => {
    if (item) update(await action<WebsiteInstallation>({ action: "verify", id: item.id }));
    else setHostedHealth(await action<WebsiteHealthResult>({ action: "health" }));
  });
  const checks = record?.checked_at && record?.page_url === websiteAddress(page)?.href
    && (!record.checks?.version || record.checks.version === form.publishedVersion) ? record.checks : null;
  const complete = checks && [checks.website, checks.placement, checks.publication, checks.rendering].every((value) => value === "pass");

  const displaySettings = preview && record && wordpress && method === "inline" &&
    <details className="integration-advanced"><summary>Quotation display · {record.widget_mode === "popup" ? "Popup" : "Inline"}</summary>
      <QuotationPopupCustomizer key={record.id} origin={origin} hosted={hosted} brand={preview} installation={record}
        busy={busy} onSave={(mode, settings) => run(async () => {
          update(await action<WebsiteInstallation>({ action: "widget", id: record.id, mode, settings }));
        }, true)} />
    </details>;

  let heading: string;
  let subtitle: string | undefined;
  let indicator: string | undefined;
  let icon: ReactNode;
  let content: ReactNode;

  if (screen === "health" && canManage) {
    heading = "Integration health";
    subtitle = share?.title ?? form.title;
    icon = <Activity />;
    content = <><IntegrationHealth business={business} form={form} hosted={hosted} installations={installations}
      selected={healthInstallation} onSelect={setHealthInstallation} hostedResult={hostedHealth} busy={busy}
      onCheck={checkHealth} onManage={resume} />{back("entry")}</>;
  } else if (!live) {
    heading = "Quotation unavailable";
    subtitle = "Resume or republish the quotation from the builder to connect a new installation.";
    content = <div className="integration-actions"><Link className="button button-primary" href={`/app/builder?form=${form.id}`}>Open quote builder <ArrowRight size={16} /></Link>
      {canManage && <button type="button" className="text-link" onClick={() => openHealth()}>Integration health</button>}</div>;
  } else if (screen === "entry") {
    heading = "Your quotation is live!";
    icon = <CheckCircle2 />;
    content = <div className="integration-choices">
      {canManage && <button className="integration-choice" type="button" onClick={restart}><Globe2 aria-hidden="true" />
        <span><strong>Connect my website</strong><small>Add a quotation button or display your quotation on your site.</small></span><ChevronRight aria-hidden="true" /></button>}
      <button className="integration-choice" type="button" onClick={() => go("share")}><Share2 aria-hidden="true" />
        <span><strong>Share my quotation directly</strong><small>Send your quotation link. No website needed.</small></span><ChevronRight aria-hidden="true" /></button>
      {canManage && !freshPublication && <button type="button" className="text-link integration-health-entry" onClick={() => openHealth()}>
        <Activity size={17} aria-hidden="true" />Integration health</button>}
    </div>;
  } else if (screen === "share") {
    heading = "Share your quotation";
    subtitle = share ? share.title + " · Published form" : "Published form";
    icon = <Share2 />;
    content = <>
      {share ? <GeneratorShareCard detail={share} onCopied={markCopied} />
        : <div><h2>Your quotation link</h2>{directLink}<p role="status">The sharing tools couldn’t load. You can still copy your link.</p></div>}
      <div className="integration-actions">{canManage && <button className="text-link" type="button" onClick={restart}>Connect my website <ArrowRight size={16} aria-hidden="true" /></button>}{back("entry")}</div>
    </>;
  } else if (screen === "method") {
    heading = "Connect your website";
    subtitle = "Choose how visitors will open your quotation.";
    content = <>
      <fieldset className="integration-choices"><legend className="sr-only">Website method</legend>
        {(["button", "inline"] as const).map((option) => <label className="integration-choice" key={option}>
          {option === "button" ? <Link2 aria-hidden="true" /> : <Monitor aria-hidden="true" />}
          <span><strong>{option === "button" ? "Add a quotation button" : "Display inside my website"}</strong>
            <small>{option === "button" ? "Open your hosted quotation from a button. Works with most websites." : "Let customers use the quotation without leaving your page."}</small></span>
          <input type="radio" name="website-method" checked={method === option} onChange={() => setMethod(option)} />
        </label>)}
      </fieldset>
      <div className="integration-actions">{primary("Continue", () => go("address"))}{back("entry")}</div>
    </>;
  } else if (screen === "address") {
    indicator = "Step 1 — Website address";
    heading = "What's your website address?";
    subtitle = "We’ll look at your public website to find the right instructions.";
    content = <form onSubmit={detect} className="integration-flow">
      <label className="input-field"><span>Website address</span>
        <input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="www.yourbusiness.com"
          inputMode="url" autoComplete="url" maxLength={500} required disabled={busy} aria-invalid={Boolean(error)} /></label>
      <div className="integration-actions"><button className="button button-primary" disabled={busy}>{busy ? "Checking website…" : "Continue"}<ArrowRight size={16} /></button>
        {back("method")}{finishLater}</div>
    </form>;
  } else if (screen === "platform") {
    indicator = "Step 2 — Identify website platform";
    heading = correcting || detected === "unknown" ? "We couldn't identify your website platform" : `${websitePlatforms[detected]} identified`;
    subtitle = correcting ? "Choose your platform, or continue if you’re unsure." : "Your website appears to use this platform.";
    icon = correcting ? undefined : <CheckCircle2 />;
    content = <>
      <p className="integration-address">{site?.href ?? website}</p>
      {correcting && <label className="input-field"><span>Website platform</span><select value={platform} onChange={(event) => setPlatform(event.target.value as WebsitePlatform)}>
        {Object.entries(websitePlatforms).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>}
      <div className="integration-actions">{primary(correcting ? "Continue" : `Continue with ${websitePlatforms[detected]}`,
        () => void run(async () => { await save("install"); go("install"); }))}
        {!correcting && <button className="text-link" type="button" disabled={busy} onClick={() => setCorrecting(true)}>That’s not correct</button>}
        {back("address")}{finishLater}</div>
    </>;
  } else if (screen === "install") {
    indicator = "Step 3 — Installation";
    heading = method === "button" ? "Add your quotation button" : wordpress ? "Install InstantQuote" : platform === "wix" ? "Display your quotation on Wix" : "Let's get you started";
    if (method === "button") {
      subtitle = `Add a button to ${site?.hostname ?? "your website"} using your website editor.`;
      content = <><div><h2>Your quotation link</h2><div className="integration-url"><span>{origin + buttonLink}</span>
        <CopyPublicLink path={buttonLink} label="Copy link" onCopied={markCopied} /></div></div>
        <ol className="integration-steps"><li>Open your website editor.</li><li>Add a button or select an existing one.</li>
          <li>Label it <strong>Get a Quote</strong>.</li><li>Attach your quotation link and publish the page.</li></ol>
        <div className="integration-actions">{primary("Verify installation", beginVerify)}{back("platform")}{finishLater}</div></>;
    } else if (wordpress) {
      content = <><div className="integration-plugin"><Zap aria-hidden="true" /><div><h2>InstantQuote for WordPress</h2><p>One plugin for the WordPress block editor and Elementor.</p></div></div>
        <p>Open WordPress with an administrator account. Directory availability is unverified. If your administrator has installed an approved package, open its InstantQuote settings and choose Connect your account.</p>
        {displaySettings}
        <p className="muted">Use a desktop editor if your mobile editor can’t place or publish the widget.</p>
        <div className="integration-actions">{wordpressAdmin && <a className="button button-primary" href={wordpressAdmin} target="_blank" rel="noopener">Open WordPress admin <ExternalLink size={16} /></a>}
          <button className="text-link" type="button" onClick={() => go("placement")}>Preview my quotation</button>
          {back("platform")}{finishLater}</div><div className="integration-actions">
          <button className="text-link" type="button" disabled={busy} onClick={() => void run(async () => { await save("install", { method: "button" }); setMethod("button"); })}>Add a website button instead</button>
          </div></>;
    } else if (platform === "wix") {
      content = <><div><h2>Quotation address for Wix</h2><div className="integration-url"><span>{origin + embed}</span>
        <CopyPublicLink path={embed} label="Copy quotation address" /></div></div>
        {origin.startsWith("http:") && <p className="muted">Wix requires a publicly reachable HTTPS address. This local address is for preview.</p>}
        <ol className="integration-steps"><li>Open the Wix editor.</li><li>Under Add Elements, select Embed Code, then Embed a site.</li>
          <li>Paste the quotation address. Adjust the element height in your desktop and mobile layouts.</li><li>Preview the page, then publish.</li></ol>
        <div className="integration-actions">{primary("Verify installation", beginVerify)}
          <button className="text-link" type="button" onClick={() => go("placement")}>Preview my quotation</button>{back("platform")}{finishLater}</div></>;
    } else {
      subtitle = "Use your hosted quotation with a website button, or share the link with customers.";
      content = <><div className="integration-actions">{primary("Add a website button instead",
        () => void run(async () => { await save("install", { method: "button" }); setMethod("button"); }))}{shareDirectly}</div>
        <details className="integration-advanced"><summary>Advanced HTML embed</summary><label className="input-field"><span>Iframe example</span>
          <textarea rows={4} readOnly value={`<iframe src="${origin}${embed}" title="Service quotation" width="100%" height="760" loading="lazy" style="border:0"></iframe>`}
            onFocus={(event) => event.target.select()} /></label>
          <button type="button" className="text-link" onClick={(event) => {
            const field = event.currentTarget.parentElement?.querySelector("textarea");
            if (field) void navigator.clipboard?.writeText(field.value).catch(() => { field.focus(); field.select(); });
          }}>Copy embed code</button></details>
        <div className="integration-actions">{back("platform")}{finishLater}</div></>;
    }
  } else if (screen === "authorize") {
    indicator = "Step 4 — Authorization";
    heading = "Connect your account";
    subtitle = site?.href;
    icon = <ShieldCheck />;
    content = <><ul className="integration-permissions">
      <li><Check size={16} /> Access the selected published quotation</li>
      <li><Check size={16} /> Display it on the pages you approve in WordPress</li>
      <li><Check size={16} /> Reflect your published updates automatically</li>
      </ul>
      <p className="integration-address">{form.title}</p>
      {approved ? <p role="status">Approved. Return to InstantQuote settings in WordPress and choose Finish connection.</p> :
        <div className="integration-actions">{primary("Authorize connection", () => void run(async () => {
          // The initial list may still be loading. Resolve the existing installation before authorizing.
          const current = await readInstallations(endpoint, form.id);
          const existing = current.find((item) => !item.connected_at && item.website === site?.href && item.method === "inline" && wordpressPlatform(item.platform));
          const next = existing ?? await save("install");
          await action({ action: "authorize", id: next.id, website: site?.href, challenge });
          update(next);
          setApproved(true);
        }), !challenge)}{back("entry")}</div>}</>;
  } else if (screen === "placement") {
    indicator = wordpress && connected ? "Step 5 — Placement" : undefined;
    heading = "Where should your quotation appear?";
    subtitle = wordpress ? "Choose a real page in InstantQuote settings in WordPress, then add its block or Elementor widget." :
      "Choose the page in Wix and place the quotation in an Embed a site element.";
    content = <><div className="integration-placement"><p><strong>{site?.hostname ?? "Your website"}</strong><span>Quotation preview</span></p>
      <iframe title="Published quotation placement preview" src={embed + "?placement=preview"} loading="lazy" /></div>
      <p className="muted">This shows your published quotation. Check its position and size in your website editor before publishing.</p>
      <div className="integration-actions">{primary("Verify installation", beginVerify)}{back("install")}{finishLater}</div></>;
  } else if (screen === "verify") {
    indicator = "Final step — Verification";
    heading = complete ? "You're all set!" : "Verify your installation";
    subtitle = complete ? "Your website links to the published quotation. New quotations use the latest published updates." :
      "Enter the published page where you placed your quotation.";
    icon = complete ? <CheckCircle2 /> : undefined;
    content = <>{connected && displaySettings}<form className="integration-flow" onSubmit={(event) => {
      event.preventDefault();
      if (record) void run(async () => { const next = await action<WebsiteInstallation>({ action: "verify", id: record.id, page }); update(next); });
    }}>
      <label className="input-field"><span>Published website page</span><input value={page} onChange={(event) => setPage(event.target.value)}
        placeholder="www.yourbusiness.com/services" required maxLength={500} inputMode="url" disabled={busy} /></label>
      {checks && <ul className="integration-checks">{([
        ["Website reachable", checks.website], ["Quotation detected", checks.placement],
        ["Correct published configuration", checks.publication], ["Public quotation loads", checks.rendering],
      ] as const).map(([label, state]) => <li key={label}><span>{label}</span>
        <strong data-state={state}>{state === "pass" ? "Verified" : state === "failed" ? "Not found" : "Unverified"}</strong></li>)}</ul>}
      {checks && !complete && <p className="muted">{checks.website !== "pass" ? "We couldn’t confirm the website page. Make sure it’s public and try again." :
        checks.placement === "failed" ? "We didn’t find this quotation on the page. Check the address and publish the page again." :
          "Check the quotation on the published website in a browser. A page check can’t confirm that the widget renders on the site."}</p>}
      {connected && <p className="muted">WordPress is connected. Your approved widget uses the latest published version.</p>}
      <div className="integration-actions"><button className="button button-primary" disabled={busy || !record}>{busy ? "Checking installation…" : checks ? "Check again" : "Check installation"}</button>
        {record && <button type="button" className="text-link" disabled={busy} onClick={() => openHealth(record)}>View integration health</button>}
        {complete ? <button type="button" className="text-link" onClick={restart}>Add another integration</button> : back("install")}{finishLater}</div>
    </form></>;
  } else {
    heading = "Website setup saved";
    subtitle = "Resume the installation when you’re ready. Your quotation link is available now.";
    content = <>{directLink}<div className="integration-actions">{primary("Resume setup", () => record && resume(record), !record)}{shareDirectly}</div></>;
  }

  return <section className="integration-studio" aria-labelledby="integration-heading">
    <header className="integration-studio-nav"><span className="integration-studio-logo"><Zap size={17} aria-hidden="true" /> InstantQuote</span><span>Integration studio</span>
      {!freshPublication && forms.length > 1 && <label><span className="sr-only">Published quotation</span><select value={form.id} onChange={(event) => {
        const query = new URLSearchParams(window.location.search);
        query.set("form", event.target.value);
        if (screen === "share") query.set("share", "1");
        else query.delete("share");
        if (screen === "health") query.set("health", "1");
        else query.delete("health");
        window.location.assign("/app/integration?" + query);
      }}>{forms.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}{entry.publishedVersion === null ? " · Unavailable" : ""}</option>)}</select></label>}
    </header>
    <div className="integration-stage">
      <div className="integration-heading" data-centered={screen === "entry" || (screen === "platform" && !correcting) || screen === "authorize"}>
        {icon && <div className="integration-stage-icon" aria-hidden="true">{icon}</div>}
        {indicator && <p className="integration-step">{indicator}</p>}
        <h1 id="integration-heading" tabIndex={-1}>{heading}</h1>{subtitle && <p>{subtitle}</p>}
      </div>
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {content}
    </div>
    {canManage && !freshPublication && (screen === "entry" || screen === "saved" || screen === "share") && installations.length > 0 &&
      <section className="integration-stage" aria-label="Website installations"><h2>Website installations</h2>
        <ul className="integration-checks">{installations.map((item) => <li key={item.id}><div><strong>{websiteAddress(item.website)?.hostname}</strong>
          <p className="muted">{item.method === "button" ? "Quotation button" : item.widget_mode === "popup" ? "Popup quotation" : "Inline quotation"} · {item.connected_at ? "Connected to WordPress" : item.checks?.placement === "pass" ? "Quotation detected" : "Setup saved"}</p></div>
          <div className="integration-actions"><button className="text-link" onClick={() => resume(item)} disabled={busy || !live}>Resume</button>
            <button className="text-link" disabled={busy} onClick={() => openHealth(item)}>Check health</button>
            <button className="text-link" disabled={busy} onClick={() => {
              if (!window.confirm("Remove this installation from InstantQuote? Your quotation and enquiries will remain available.")) return;
              void run(async () => { await action({ action: "remove", id: item.id }); setInstallations((list) => list.filter(({ id }) => id !== item.id)); if (record?.id === item.id) { setRecord(null); go("entry"); } });
            }}>Remove</button></div></li>)}</ul></section>}
    {live && screen !== "share" && screen !== "entry" && screen !== "health" && <footer className="integration-actions integration-fallback">
      <Link href={hosted} target="_blank" rel="noopener" className="text-link">Open your hosted quotation <ExternalLink size={14} /></Link>
      {screen !== "saved" && !(screen === "install" && method === "inline" && !wordpress && platform !== "wix") && shareDirectly}</footer>}
  </section>;
}
