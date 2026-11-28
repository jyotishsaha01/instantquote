export const workspaceRoles = ["owner", "admin", "member"] as const;
export type WorkspaceRole = typeof workspaceRoles[number];
export const invitationRoles = ["member", "admin"] as const;
export type InvitationRole = typeof invitationRoles[number];
export const invitationTokenFormat = /^[A-Za-z0-9_-]{43}$/;

export const roleLabels: Record<WorkspaceRole, string> = { owner: "Owner", admin: "Admin", member: "Member" };

export type WorkspaceChoice = { id: string; name: string; role: WorkspaceRole };
export type TeamMember = { id: string; email: string; role: WorkspaceRole; isSelf: boolean };
export type TeamInvitation = { id: string; email: string; role: InvitationRole; expiresAt: string };
export type WorkspaceTeam = { members: TeamMember[]; invitations: TeamInvitation[] };
