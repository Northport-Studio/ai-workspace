/**
 * Settings → Access: reads who can open the workspace, once per opened tab, and lets the project's owners change a
 * member's own role here (Editor, Viewer, or none: back to what the organization gives everyone). What `AccessTab` draws.
 */
import { untrack } from "svelte";
import { type GrantChoice, type OrgAccess, ShareState, type ShareMember } from "#lib/state/share.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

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

export function accessTab(session: () => WorkspaceSession) {
	const share = untrack(() => new ShareState(session().workspace!.id));
	void share.load();
	const people = $derived((share.share?.members ?? []).filter((member) => member.role));
	let busy = $state<string | null>(null);

	return {
		share,
		get people() {
			return people;
		},
		get busy() {
			return busy;
		},
		async setRole(member: ShareMember, choice: GrantChoice) {
			if (busy || choice === grantValue(member)) return;
			busy = member.userId;
			try {
				const after = await share.setRole(member.userId, choice);
				if (share.error) toasts.show(share.error, "error");
				else toasts.show(grantToast(member.name, choice, after));
			} finally {
				busy = null;
			}
		},
	};
}
