"use client";

import Link from "next/link";
import { Building2, LogOut, ShieldCheck } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { roleLabels, type TeamMember, type WorkspaceChoice, type WorkspaceRole } from "../domain/workspace-team";
import { BusinessForm } from "./business-form";
import { useWorkspace, useWorkspaceContext } from "./workspace";

export type WorkspaceManagementValues = { canCreate: boolean; role?: WorkspaceRole; otherMembers: TeamMember[] };

export function WorkspacePicker({ choices, beforeSwitch }: {
  choices: WorkspaceChoice[]; beforeSwitch?: () => Promise<boolean> | undefined;
}) {
  const { profile, draftEditor } = useWorkspaceContext();
  const pickerId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function switchTo(id: string) {
    setBusy(true);
    setError("");
    try {
      if ((draftEditor && !(await draftEditor.flush())) || await beforeSwitch?.() === false) {
        throw new Error("Resolve the unsaved quotation draft before switching workspaces.");
      }
      const response = await fetch(`/api/workspaces/${id}/active`, { method: "POST" });
      if (!response.ok) throw new Error("Couldn’t switch workspaces. Refresh to see your current access.");
      window.location.replace("/app");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Couldn’t switch workspaces. Try again.");
      setBusy(false);
    }
  }

  return <div className="workspace-picker">
    {profile && <div className="input-field"><label htmlFor={pickerId}>Active workspace</label>
      <select id={pickerId} value={profile.id} disabled={busy} onChange={(event) => void switchTo(event.target.value)}>
        {choices.map(({ id, name, role }) => <option key={id} value={id}>{`${name} · ${roleLabels[role]}`}</option>)}
      </select>
    </div>}
    <Link href="/app/workspaces" className="text-link"><Building2 size={15} aria-hidden="true" /> Manage workspaces</Link>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
  </div>;
}

export function WorkspaceManagement({ canCreate, role, otherMembers }: WorkspaceManagementValues) {
  const { profile } = useWorkspaceContext();
  const { draft } = useWorkspace();
  const newOwnerId = useId();
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = otherMembers.find((member) => member.id === targetId);
  const lastOwner = role === "owner" && !otherMembers.some((member) => member.role === "owner");

  async function changeMembership(action: "leave" | "transfer") {
    if (!profile || busy || (action === "transfer" && !target)) return;
    const prompt = action === "leave"
      ? `Leave ${profile.name}? You’ll need a new invitation to regain access.`
      : `Transfer ownership of ${profile.name} to ${target?.email}? You’ll become a manager.`;
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${profile.id}/membership`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, targetId: action === "transfer" ? targetId : undefined }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Couldn’t update your workspace membership.");
      }
      window.location.replace(action === "leave" ? "/app" : "/app/workspaces");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Couldn’t update your workspace membership.");
      setBusy(false);
    }
  }

  function transfer(event: FormEvent) {
    event.preventDefault();
    void changeMembership("transfer");
  }

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACES</p><h1>Manage workspaces</h1>
      <p>Each business has its own settings, quotations, enquiries and team.</p></div></div>
    <div className="team-layout">
      <section className="panel setup-card" aria-labelledby="create-workspace-heading">
        <h2 id="create-workspace-heading">Create a workspace</h2>
        {canCreate ? <BusinessForm profile={null} initialQuote={draft} workspaceSetup
          onSaved={() => window.location.replace("/app")} /> :
          <p>Your account can’t create another workspace right now. You can still join another business by invitation.</p>}
      </section>
      {profile && role && <section className="panel setup-card" aria-labelledby="membership-heading">
        <h2 id="membership-heading">{profile.name}</h2>
        <p>Your role is {roleLabels[role].toLowerCase()}.</p>
        {role === "owner" && <>
          <p>Transfer ownership to a current teammate to become a manager of this workspace.</p>
          {otherMembers.length ? <form className="team-invite" onSubmit={transfer}>
            <div className="input-field"><label htmlFor={newOwnerId}>New owner</label><select id={newOwnerId} disabled={busy} required value={targetId}
              onChange={(event) => setTargetId(event.target.value)}>
              <option value="">Select a teammate</option>
              {otherMembers.map(({ id, email }) => <option key={id} value={id}>{email}</option>)}
            </select></div>
            <button className="button button-outline" type="submit" disabled={!target || busy}>
              <ShieldCheck size={16} aria-hidden="true" /> Transfer ownership
            </button>
          </form> : <Link className="text-link" href="/app/team">Invite a teammate</Link>}
        </>}
        <div className="inline-actions">
          <button type="button" className="button button-outline team-remove" disabled={busy || lastOwner}
            onClick={() => void changeMembership("leave")}><LogOut size={16} aria-hidden="true" /> Leave workspace</button>
        </div>
        {lastOwner && <p>Transfer ownership before leaving this workspace.</p>}
        {error && <p role="alert" className="notice error-notice">{error}</p>}
      </section>}
    </div>
  </>;
}
