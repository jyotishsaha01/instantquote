"use client";

import { AlertCircle, BadgeCheck, CircleHelp, ExternalLink, Link2, RefreshCw } from "lucide-react";
import type { WebsiteHealthResult, WebsiteInstallation } from "../domain/website-integration";
import { websiteAddress, websitePlatforms, wordpressPlatform } from "../domain/website-integration";
import { websiteHealthRows, websiteHealthStatus, websiteMethodLabel } from "../domain/website-health";

const heading = {
  healthy: "Everything looks good!",
  failed: "Your integration needs attention",
  unverified: "We couldn't complete the check",
};
const stateLabel = { pass: "Pass", failed: "Failed", unverified: "Unverified" };
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function IntegrationHealth({ business, form, hosted, installations, selected, onSelect, hostedResult, busy, onCheck, onManage }: {
  business: string; form: { id: string; publishedVersion: number | null }; hosted: string;
  installations: WebsiteInstallation[]; selected: string; onSelect: (id: string) => void; hostedResult: WebsiteHealthResult | null;
  busy: boolean; onCheck: (installation?: WebsiteInstallation) => void; onManage: (installation: WebsiteInstallation) => void;
}) {
  const installation = installations.find(({ id }) => id === selected);
  const website = installation && websiteAddress(installation.page_url ?? installation.website);
  const result = installation ? (installation.checks && installation.checked_at
    ? { checks: installation.checks, checked_at: installation.checked_at } : null) : hostedResult;
  const method = installation ? websiteMethodLabel(installation) : "Hosted link and QR code";
  const rows = result && websiteHealthRows(result.checks, !installation, form.publishedVersion);
  const status = result && websiteHealthStatus(result.checks, !installation, form.publishedVersion);
  const Icon = status === "healthy" ? BadgeCheck : status === "failed" ? AlertCircle : CircleHelp;
  const lastSuccessful = result?.checks.lastSuccessful ?? installation?.checks?.lastSuccessful
    ?? (status === "healthy" ? result?.checked_at : undefined);

  return <div className="integration-health" aria-busy={busy}>
    <div className="integration-health-site">
      <p><strong>{business}</strong>{website && <span>{website.host}{website.pathname !== "/" ? website.pathname : ""}</span>}</p>
      {installation && <p>
        <span>{installation.platform === "unknown" ? "Platform unconfirmed" : websitePlatforms[installation.platform]}</span>
        <span>{installation.connected_at ? "Plugin connected" : installation.method === "inline" && wordpressPlatform(installation.platform)
          ? "Plugin connection pending" : "Installation saved"}</span>
      </p>}
    </div>
    <label className="input-field"><span>Integration method</span>
      <select value={installation?.id ?? ""} disabled={busy} onChange={(event) => onSelect(event.target.value)}>
        <option value="">Hosted link and QR code</option>
        {installations.map((item) => {
          const address = websiteAddress(item.page_url ?? item.website);
          const name = address ? address.host + (address.pathname === "/" ? "" : address.pathname) : "Saved website";
          return <option key={item.id} value={item.id}>{websiteMethodLabel(item)} · {name}</option>;
        })}
      </select>
    </label>
    <div className="integration-actions integration-health-actions">
      <button type="button" className="button button-primary" disabled={busy} onClick={() => onCheck(installation)}>
        {busy ? "Checking your integration…" : result ? "Check again" : "Check my integration"}
        <RefreshCw size={16} aria-hidden="true" />
      </button>
      {form.publishedVersion && <a className="text-link" href={hosted} target="_blank" rel="noopener noreferrer">
        Open hosted quotation <ExternalLink size={15} aria-hidden="true" />
      </a>}
    </div>
    {busy ? <p className="integration-health-progress" role="status">Checking {method.toLowerCase()}…</p>
      : result && status && rows ? <>
        <div className="integration-health-result" data-state={status} role="status">
          <span><Icon size={25} aria-hidden="true" /></span>
          <h2>{heading[status]}</h2>
          <p>{method} · Checked <time dateTime={result.checked_at}>{dateLabel(result.checked_at)}</time></p>
          {lastSuccessful && <p>Last successful check <time dateTime={lastSuccessful}>{dateLabel(lastSuccessful)}</time></p>}
        </div>
        <ul className="integration-health-checks">
          {rows.map(({ key, label, state, note }) => {
            const StateIcon = state === "pass" ? BadgeCheck : state === "failed" ? AlertCircle : CircleHelp;
            return <li key={key} data-state={state}>
              <StateIcon size={19} aria-hidden="true" /><div><strong>{label}</strong>{note && <p>{note}</p>}</div>
              <span>{stateLabel[state]}</span>
            </li>;
          })}
        </ul>
        {status !== "healthy" && <details className="integration-advanced integration-health-help">
          <summary>Help me fix this</summary>
          {form.publishedVersion === null ? <p>Resume or publish this quotation before checking again. Your existing link will work when it is live.</p>
            : installation ? <>
              {rows.some(({ key, state }) => key === "website" && state !== "pass") && <p>Open the published website page. Confirm the address and check that visitors can reach it without signing in.</p>}
              {rows.some(({ key, state }) => key === "placement" && state !== "pass") && <p>Open the website editor. Confirm the button or widget points to this quotation, then publish the page.</p>}
              {rows.some(({ key, state }) => key === "publication" && state !== "pass") && <p>Open the hosted quotation to confirm the latest changes. Then run the integration check again.</p>}
              {rows.some(({ key, state }) => key === "plugin" && state !== "pass") && <p>Check that the InstantQuote plugin is active and the page uses the approved connection.</p>}
              <p>Try the quotation on the published website and on a phone if this check could not confirm how it renders.</p>
              <button type="button" className="text-link" onClick={() => onManage(installation)}>Review installation</button>
            </> : <p>Open the hosted quotation, try a sample selection and check again. Check the published version in the builder if the page is still unavailable.</p>}
          {form.publishedVersion === null && <a className="text-link" href={`/app/builder?form=${form.id}`}>Open quote builder</a>}
        </details>}
      </> : <p className="integration-health-progress"><Link2 size={17} aria-hidden="true" />Check this integration to see whether customers can open your quotation.</p>}
  </div>;
}
