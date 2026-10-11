import { z } from "zod";

/** `viewer` reads everything it can see and writes nothing; it takes no seat, and only team plans have viewers (`plans.ts`). */
export const OrgRole = z.enum(["owner", "admin", "member", "viewer"]);
export type OrgRole = z.infer<typeof OrgRole>;

/** Roles that can edit, and so take a seat: owners, admins and members. */
export const takesSeat = (role: OrgRole | null | undefined): boolean => role === "owner" || role === "admin" || role === "member";

/** Role a person holds on one workspace. `owner` is display-only: org owners and admins. */
export const WorkspaceRole = z.enum(["owner", "editor", "viewer"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRole>;

/** What "anyone in the org" gets on a workspace. */
export const WorkspaceOrgAccess = z.enum(["edit", "view", "none"]);
export type WorkspaceOrgAccess = z.infer<typeof WorkspaceOrgAccess>;

export const isOrgAdmin = (role: OrgRole | null | undefined): boolean =>
	role === "owner" || role === "admin";

/** A personal runner's owner and whether they let others edit what it hosts. */
export interface PersonalRunnerPolicy {
	ownerId: string;
	othersCanEdit: boolean;
}

/**
 * Effective workspace role: org owners/admins always own it; an explicit
 * workspace membership wins next; otherwise the org-wide access applies.
 * On someone's personal runner the runner's owner owns the workspace and
 * everyone else is capped: viewer, or at most editor when the owner allows it.
 * An org viewer, and anyone `readOnly` (their org is over its seats), is at
 * most a viewer everywhere, whatever else says so, personal runners included.
 */
export function effectiveWorkspaceRole(input: {
	orgRole: OrgRole | null;
	memberRole: WorkspaceRole | null;
	orgAccess: WorkspaceOrgAccess;
	/** Set when the workspace lives on someone's personal runner. */
	personalRunner?: PersonalRunnerPolicy | null;
	userId?: string;
	/** The org is over its plan's seats and this person is not the one who keeps full access. */
	readOnly?: boolean;
}): WorkspaceRole | null {
	const role = uncappedWorkspaceRole(input);
	if (!role) return null;
	return input.orgRole === "viewer" || input.readOnly ? "viewer" : role;
}

function uncappedWorkspaceRole(input: {
	orgRole: OrgRole | null;
	memberRole: WorkspaceRole | null;
	orgAccess: WorkspaceOrgAccess;
	personalRunner?: PersonalRunnerPolicy | null;
	userId?: string;
}): WorkspaceRole | null {
	if (!input.orgRole) return null;
	const base: WorkspaceRole | null = isOrgAdmin(input.orgRole)
		? "owner"
		: (input.memberRole ?? (input.orgAccess === "edit" ? "editor" : input.orgAccess === "view" ? "viewer" : null));
	const p = input.personalRunner;
	if (!p) return base;
	if (input.userId === p.ownerId) return "owner";
	if (!base) return null;
	return p.othersCanEdit ? (base === "owner" ? "editor" : base) : "viewer";
}

export const canEditWorkspace = (role: WorkspaceRole | null): boolean =>
	role === "owner" || role === "editor";
