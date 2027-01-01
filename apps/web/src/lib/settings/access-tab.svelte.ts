/**
 * A project member's own role (Editor, Viewer, or none: back to what the organization gives everyone), as Project →
 * Members (`sections/project-members`) shows and changes it.
 */
import type { GrantChoice, OrgAccess, ShareMember } from "#lib/state/share.svelte.ts";

/** Org owners and admins always have full access: their role here does not change. */
export const canChangeGrant = (member: Pick<ShareMember, "orgRole">): boolean => member.orgRole !== "owner" && member.orgRole !== "admin";

/** The select's value: their own grant, or `none` when their access comes from the organization. */
export const grantValue = (member: Pick<ShareMember, "role" | "explicit">): GrantChoice => (member.explicit && (member.role === "editor" || member.role === "viewer") ? member.role : "none");

/** Editor, Viewer, and what clearing the grant leaves them with. */
export function grantOptions(orgAccess: OrgAccess): { value: GrantChoice; label: string }[] {
	const none = orgAccess === "edit" ? "As the organization (can edit)" : orgAccess === "view" ? "As the organization (can view)" : "No access";
	return [
		{ value: "editor", label: "Editor" },
		{ value: "viewer", label: "Viewer" },
		{ value: "none", label: none },
	];
}

export function grantToast(name: string, choice: GrantChoice, after: ShareMember | null): string {
	if (choice !== "none") return `${name} is ${choice === "editor" ? "an editor" : "a viewer"} of this project now`;
	return after?.role ? `${name} has the organization's access now` : `${name} no longer has access to this project`;
}


