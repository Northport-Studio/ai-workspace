import { z } from "zod";

export const OrgRole = z.enum(["owner", "admin", "member"]);
export type OrgRole = z.infer<typeof OrgRole>;

/** Role a person holds on one workspace. `owner` is display-only: org owners and admins. */
export const WorkspaceRole = z.enum(["owner", "editor", "viewer"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRole>;

/** What "anyone in the org" gets on a workspace. */
export const WorkspaceOrgAccess = z.enum(["edit", "view", "none"]);
export type WorkspaceOrgAccess = z.infer<typeof WorkspaceOrgAccess>;

export const isOrgAdmin = (role: OrgRole | null | undefined): boolean =>
	role === "owner" || role === "admin";

/**
 * Effective workspace role: org owners/admins always own it; an explicit
 * workspace membership wins next; otherwise the org-wide access applies.
 */
export function effectiveWorkspaceRole(input: {
	orgRole: OrgRole | null;
	memberRole: WorkspaceRole | null;
	orgAccess: WorkspaceOrgAccess;
}): WorkspaceRole | null {
	if (!input.orgRole) return null;
	if (isOrgAdmin(input.orgRole)) return "owner";
	if (input.memberRole) return input.memberRole;
	if (input.orgAccess === "edit") return "editor";
	if (input.orgAccess === "view") return "viewer";
	return null;
}

export const canEditWorkspace = (role: WorkspaceRole | null): boolean =>
	role === "owner" || role === "editor";
