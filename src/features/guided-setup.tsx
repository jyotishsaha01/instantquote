"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Sparkles } from "lucide-react";
import type { QuoteEnquiryReceipt } from "../domain/quote-enquiry";
import type { Answers, Quote } from "../domain/quote";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { quoteSetupProgress, type QuoteSetupCheck } from "../domain/quote-setup";
import { QuoteForm } from "./quote-form";

export type SetupProgress = ReturnType<typeof quoteSetupProgress>;

export async function saveSetupCheck(workspaceId: string, form: string, action: QuoteSetupCheck, version: number, answers?: Answers) {
  const response = await fetch(`/api/workspaces/${workspaceId}/quote-setup`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ form, action, version, answers }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.complete) throw new Error(data?.error ?? "Couldn’t save your setup progress. Try again.");
  return data.estimate as Pick<QuoteEnquiryReceipt, "totalCents" | "currency" | "estimate"> | undefined;
}

export function SetupPrompt({ preferenceKey, progress }: { preferenceKey: string; progress: SetupProgress | null }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try { setHidden(window.localStorage.getItem(preferenceKey) === "dismissed"); } catch {}
  }, [preferenceKey]);
  const completed = progress ? Object.values(progress).filter(Boolean).length : null;
  if (hidden || completed === 6) return null;
  return <section className="draft-banner">
    <span className="draft-icon"><Sparkles size={24} /></span>
    <div><h2>{progress?.template ? "Continue setting up your first quote" : "Set up your first quote"}</h2>
      <p>{completed === null ? "Open guided setup to check your progress." : `${completed} of 6 steps complete`}</p></div>
    <Link className="button button-lime" href="/app/onboarding">{progress?.template ? "Resume setup" : "Open guided setup"} <ArrowRight size={16} /></Link>
    <button type="button" className="button button-quiet setup-dismiss" onClick={() => {
      try { window.localStorage.setItem(preferenceKey, "dismissed"); } catch {}
      setHidden(true);
    }}>Dismiss</button>
  </section>;
}

export function GuidedSetup({ form, progress, check }: {
  form: QuoteFormSummary;
  progress: SetupProgress | null;
  check?: { workspaceId: string; version: number; action: "pricing" | "enquiry"; quote: Quote };
}) {
  const router = useRouter();
  const builder = `/app/builder?form=${form.id}`;
  const guide = `/app/onboarding?form=${form.id}`;
  const actions = [
    { title: "Create your workspace", href: "/app/workspaces", label: "Manage workspaces", done: progress?.workspace },
    { title: "Choose a template and save a draft", href: builder, label: "Open your draft", done: progress?.template },
    { title: "Configure and test pricing", href: `${builder}&tab=pricing`, label: "Edit pricing", done: progress?.pricing,
      test: `${guide}&setup=pricing` },
    { title: "Publish your quotation form", href: builder, label: "Open publishing controls", done: progress?.publish },
    { title: "Share your link or embed the form", href: `/app/integration?form=${form.id}`, label: "Website integration",
      done: progress?.share, locked: !progress?.publish },
    { title: "Submit a test enquiry", href: `${guide}&setup=enquiry`, label: "Open test form",
      done: progress?.enquiry, locked: !progress?.publish },
  ];
  const completed = progress ? Object.values(progress).filter(Boolean).length : null;
  return <>
    <div className="view-heading"><div><h1>Set up your first quote</h1>
      <p>Continue with {form.title}. Your progress is saved as you work.</p></div>
      <Link href={check ? guide : "/app"} className="button button-outline"><ArrowLeft size={16} /> {check ? "Guided setup" : "Overview"}</Link>
    </div>
    {check ? <div className="setup-test">
      <p className="notice">{check.action === "pricing" ? "Test the prices in your saved draft."
        : "Try your published form here. Test submissions don’t enter your inbox, count as activity or send email."}</p>
      <QuoteForm key={`${form.id}:${check.action}:${check.version}`} quote={check.quote} setupTest={{
        action: check.action,
        run: async (answers) => {
          const estimate = await saveSetupCheck(check.workspaceId, form.id, check.action, check.version, answers);
          if (!estimate) throw new Error("Couldn’t confirm the test. Try again.");
          router.refresh();
          return estimate;
        },
      }} />
      <Link className="button button-outline" href={guide}>Return to setup <ArrowRight size={16} /></Link>
    </div> : <section className="panel setup-card">
      <h2>{completed === actions.length ? "Your quotation form is ready" : "Your setup checklist"}</h2>
      {completed === null ? <p role="alert">Setup progress couldn’t be loaded. <a className="text-link" href={guide}>Reload setup</a>.</p> :
        <p><progress aria-label="Setup progress" value={completed} max={actions.length} /> <strong>{`${completed} of ${actions.length} steps complete`}</strong></p>}
      <ol className="setup-checklist">
        {actions.map(({ title, href, label, done, test, locked }, index) => <li key={title}>
          <span className="setup-check-icon" data-complete={done} aria-hidden="true">{done ? <Check size={16} /> : index + 1}</span>
          <div><strong>{title}</strong><small>{done ? "Complete" : locked ? "Available after publishing" : progress ? "To do" : "Status unavailable"}</small></div>
          {!locked && <div className="setup-check-links"><Link className="text-link" href={href}>{label} <ArrowRight size={14} /></Link>
            {test && <Link className="text-link" href={test}>Test saved pricing <ArrowRight size={14} /></Link>}</div>}
        </li>)}
      </ol>
      <p className="setup-optional"><Link className="text-link" href="/app/settings">Customize your business details and branding <ArrowRight size={14} /></Link> <span>Optional. Your form can use the workspace defaults.</span></p>
    </section>}
  </>;
}
