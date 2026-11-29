export const workspaceRoles = ["owner", "admin", "member"] as const;
export type WorkspaceRole = typeof workspaceRoles[number];
export const invitationRoles = ["member", "admin"] as const;
export type InvitationRole = typeof invitationRoles[number];
export const invitationTokenFormat = /^[A-Za-z0-9_-]{43}$/;

// Existing database rows and clients use "admin" for the workspace Manager role.
export const roleLabels: Record<WorkspaceRole, string> = { owner: "Owner", admin: "Manager", member: "Member" };

export type WorkspacePermission = "read" | "editProfile" | "manageForms" | "manageEnquiries" | "prepareQuotations" | "manageQuotations"
  | "exportWorkspaceData" | "deleteQuotationDraft" | "manageServices" | "manageAutomation" | "viewAnalytics" | "manageTeam";
const managers = ["owner", "admin"] as const;
const allowedRoles: Record<WorkspacePermission, readonly WorkspaceRole[]> = {
  read: workspaceRoles,
  editProfile: managers,
  manageForms: managers,
  manageEnquiries: workspaceRoles,
  prepareQuotations: workspaceRoles,
  manageQuotations: managers,
  exportWorkspaceData: managers,
  deleteQuotationDraft: ["owner"],
  manageServices: managers,
  manageAutomation: managers,
  viewAnalytics: managers,
  manageTeam: ["owner"],
};

export function hasWorkspacePermission(role: WorkspaceRole, permission: WorkspacePermission) {
  return allowedRoles[permission].includes(role);
}

export type WorkspaceChoice = { id: string; name: string; role: WorkspaceRole };
export type TeamMember = { id: string; email: string; role: WorkspaceRole; isSelf: boolean };
export type TeamInvitation = { id: string; email: string; role: InvitationRole; expiresAt: string };
export type TeamActivity = {
  id: string; action: "invited" | "resent" | "cancelled" | "accepted" | "owner_assigned" | "role_changed" | "removed" | "left";
  occurredAt: string; actorEmail: string | null; subjectEmail: string | null;
  previousRole: WorkspaceRole | null; newRole: WorkspaceRole | null;
};
export type WorkspaceTeam = { members: TeamMember[]; invitations: TeamInvitation[]; activity: TeamActivity[] };
