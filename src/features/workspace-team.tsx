"use client";

import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { Copy, MailPlus } from "lucide-react";
import { invitationRoles, roleLabels, workspaceRoles } from "../domain/workspace-team";
import type { TeamActivity, TeamMember, WorkspaceRole, WorkspaceTeam } from "../domain/workspace-team";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

type Change =
  | { action: "invite"; email: string; role: string }
  | { action: "role"; id: string; role: WorkspaceRole }
  | { action: "remove" | "revoke" | "resend"; id: string };

async function loadTeam(url: string, signal?: AbortSignal): Promise<WorkspaceTeam> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("We couldn’t load the workspace team. Try refreshing the page.");
  return response.json();
}

function MemberRow({ member, lastOwner, busy, change }: {
  member: TeamMember; lastOwner: boolean; busy: boolean; change: (update: Change, self?: boolean) => void;
}) {
  const [role, setRole] = useState(member.role);
  return <li className="team-row">
    <div className="team-identity"><strong>{member.email}</strong><small>{roleLabels[member.role]}{member.isSelf && " · You"}</small></div>
    <div className="inline-actions">
      <div className="input-field">
        <select aria-label={`Role for ${member.email}`} value={role} onChange={(event) => setRole(event.target.value as WorkspaceRole)} disabled={busy || lastOwner}>
          {workspaceRoles.map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}
        </select>
      </div>
      <button className="button button-outline" type="button" disabled={busy || lastOwner || role === member.role}
        onClick={() => {
          if (role === "owner" && !window.confirm("Owners can manage the team. Make this member an owner?")) return;
          if (member.isSelf && !window.confirm("Change your role and leave team settings?")) return;
          change({ action: "role", id: member.id, role }, member.isSelf);
        }}>Save role</button>
      <button className="button button-quiet team-remove" type="button" disabled={busy || lastOwner}
        aria-label={`Remove ${member.email}`} onClick={() => {
          if (window.confirm(`Remove ${member.email} from this workspace?`)) change({ action: "remove", id: member.id }, member.isSelf);
        }}>Remove</button>
    </div>
  </li>;
}

const activityLabels: Record<TeamActivity["action"], string> = {
  invited: "Invitation sent", resent: "Invitation resent", cancelled: "Invitation cancelled", accepted: "Invitation accepted",
  owner_assigned: "Owner assigned", role_changed: "Role changed", removed: "Member removed", left: "Member left",
};

export function Team({ workspaceId, timeSettings }: { workspaceId: string; timeSettings: WorkspaceTimeSettings }) {
  const url = `/api/workspaces/${workspaceId}/team`;
  const [team, setTeam] = useState<WorkspaceTeam | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("member");
  const invitationRoleId = useId();

  useEffect(() => {
    const controller = new AbortController();
    loadTeam(url, controller.signal).then(setTeam).catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    return () => controller.abort();
  }, [url]);

  async function change(update: Change, self = false) {
    setBusy(true);
    setError("");
    setMessage("");
    setLink("");
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (self) {
        window.location.assign("/app");
        return;
      }
      if (update.action === "invite" || update.action === "resend") {
        setLink(result.link);
        if (update.action === "invite") {
          setEmail("");
          setMessage(result.delivered ? "Invitation sent to the local inbox." : "Invitation created. Share the link with the recipient.");
        } else {
          setMessage(result.delivered ? "New link sent to the local inbox. The previous link no longer works."
            : "Share the new link with the recipient. The previous link no longer works.");
        }
      } else {
        setMessage(update.action === "role" ? "Role updated." : update.action === "remove" ? "Member removed." : "Invitation cancelled.");
      }
      setTeam(await loadTeam(url));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "We couldn’t update the workspace team. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function invite(event: FormEvent) {
    event.preventDefault();
    void change({ action: "invite", email, role });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Invitation link copied.");
    } catch {
      setMessage("Select the invitation link and copy it.");
    }
  }

  const owners = team?.members.filter((member) => member.role === "owner").length;
  return <>
    <div className="view-heading"><div><h1>Workspace team</h1><p>Invite people and manage who can access this workspace.</p></div></div>
    {message && <p className="notice" role="status">{message}</p>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    <div className="team-layout">
      <section className="panel setup-card">
        <h2>Invite a teammate</h2>
        <p>They’ll need to verify this email address. The invitation expires in seven days.</p>
        <form className="team-invite" onSubmit={invite}>
          <label className="input-field"><span>Email address</span>
            <input type="email" autoComplete="off" maxLength={160} required value={email}
              onChange={(event) => setEmail(event.target.value)} disabled={busy} />
          </label>
          <div className="input-field"><label htmlFor={invitationRoleId}>Invitation role</label>
            <select id={invitationRoleId} value={role} onChange={(event) => setRole(event.target.value)} disabled={busy}>
              {invitationRoles.map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}
            </select>
          </div>
          <button className="button button-primary" type="submit" disabled={busy}><MailPlus size={16} /> Send invitation</button>
        </form>
        {link && <div className="team-invite">
          <label className="input-field"><span>Invitation link</span><input value={link} readOnly onFocus={(event) => event.target.select()} /></label>
          <button className="button button-outline" type="button" onClick={copyLink}><Copy size={16} /> Copy link</button>
        </div>}
      </section>
      <section className="panel setup-card">
        <h2>Members</h2>
        <p>Owners manage the team. Managers can edit business settings and manage live quotes and enquiries. Members can view business settings and preview quote drafts.</p>
        {owners === 1 && <p>Assign another owner before removing or changing the role of the current owner.</p>}
        {team ? <ul className="team-list">{team.members.map((member) => <MemberRow key={`${member.id}:${member.role}`}
          member={member} lastOwner={owners === 1 && member.role === "owner"} busy={busy} change={change} />)}</ul>
          : !error && <p role="status">Loading team…</p>}
      </section>
      {team && <section className="panel setup-card">
        <h2>Pending invitations</h2>
        {team.invitations.length ? <ul className="team-list">{team.invitations.map((item) => <li className="team-row" key={item.id}>
          <div className="team-identity"><strong>{item.email}</strong>
            <small>{roleLabels[item.role]} · Expires {formatWorkspaceTimestamp(item.expiresAt, timeSettings)}</small></div>
          <div className="inline-actions">
            <button className="button button-outline" type="button" disabled={busy} aria-label={`Resend invitation to ${item.email}`}
              onClick={() => void change({ action: "resend", id: item.id })}>Resend</button>
            <button className="button button-quiet team-remove" type="button" disabled={busy} aria-label={`Cancel invitation to ${item.email}`}
              onClick={() => {
                if (window.confirm(`Cancel the invitation for ${item.email}? The link will stop working.`)) {
                  void change({ action: "revoke", id: item.id });
                }
              }}>Cancel</button>
          </div>
        </li>)}</ul> : <p>No pending invitations.</p>}
      </section>}
      {team && <section className="panel setup-card">
        <h2>Recent team activity</h2>
        {team.activity.length ? <ul className="team-list">{team.activity.map((item) => <li className="team-row" key={item.id}>
          <div className="team-identity"><strong>{activityLabels[item.action]}</strong>
            <small>{item.subjectEmail ?? "Former account"}{item.previousRole && item.newRole
              ? ` · ${roleLabels[item.previousRole]} → ${roleLabels[item.newRole]}`
              : item.newRole ? ` · ${roleLabels[item.newRole]}` : ""}</small>
            <small>By {item.actorEmail ?? "former account"}</small>
          </div>
          <time className="muted" dateTime={item.occurredAt}>{formatWorkspaceTimestamp(item.occurredAt, timeSettings)}</time>
        </li>)}</ul> : <p>No team changes have been recorded yet.</p>}
      </section>}
    </div>
  </>;
}
