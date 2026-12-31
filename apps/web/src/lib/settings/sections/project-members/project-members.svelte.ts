/**
 * Project → Members: who can open the project, what the organization gives everyone, a member's own role (Editor,
 * Viewer, or back to the organization's access), and adding someone by email. Read from the project's share
 * (`/v1/workspaces/{ws}/share`; a project's workspace has the project's id), with no workspace session. Org owners
 * and admins always have full access, so their role here does not change. The section's system.
 */
import { untrack } from "svelte";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { canChangeGrant, grantOptions, grantToast, grantValue } from "#lib/settings/access-tab.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { type GrantChoice, ShareState, type ShareMember } from "#lib/state/share.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export { canChangeGrant, grantOptions, grantValue };

export const ROLE_LABEL = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;
export const ORG_ACCESS_LABEL = { edit: "Can edit", view: "Can view", none: "No access" } as const;
export const ADD_ROLES = [
	{ value: "editor", label: "Editor" },
	{ value: "viewer", label: "Viewer" },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ProjectMembersSystem {
	share = $state.raw<ShareState | null>(null);
	/** The person whose role is being changed. */
	busy = $state<string | null>(null);
	/** The Add a member row's fields. */
	email = $state(""); // ui-state: the field
	role = $state<"editor" | "viewer">("editor"); // ui-state: the field
	addError = $state<string | null>(null);
	project = $state<SectionContext["project"]>(null);

	constructor(readonly orgState: OrgState) {}

	/** The project in scope: the page's project list may load after the system is made, so the section hands it on. */
	useProject = (project: SectionContext["project"]) => {
		if (project?.id === this.project?.id) return;
		this.project = project;
		if (!project) return void (this.share = null);
		const share = new ShareState(project.id);
		this.share = share;
		void untrack(() => share.load());
	};

	get loading(): boolean {
		return !this.share || this.share.loading;
	}
	get error(): string | null {
		return this.share?.share ? null : (this.share?.error ?? null);
	}
	/** Everyone who can open it, the owners first. */
	get people(): ShareMember[] {
		const order = { owner: 0, editor: 1, viewer: 2 } as const;
		return (this.share?.share?.members ?? []).filter((m) => m.role).sort((a, b) => order[a.role!] - order[b.role!] || a.name.localeCompare(b.name));
	}
	get me(): string | null {
		return auth.user?.id ?? null;
	}
	/** The project's owners, and the org's owners and admins, manage who is in it. */
	get canManage(): boolean {
		const orgRole = this.orgState.org?.role;
		if (orgRole === "owner" || orgRole === "admin") return true;
		return this.people.some((m) => m.userId === this.me && m.role === "owner");
	}
	get emailError(): string | null {
		const value = this.email.trim();
		return value && !EMAIL.test(value) ? "An email address, like sam@studio.com" : null;
	}

	setRole = async (member: ShareMember, choice: GrantChoice) => {
		const share = this.share;
		if (!share || this.busy || choice === grantValue(member)) return;
		this.busy = member.userId;
		try {
			const after = await share.setRole(member.userId, choice);
			if (share.error) toasts.show(share.error, "error");
			else toasts.show(grantToast(member.name, choice, after));
		} finally {
			this.busy = null;
		}
	};

	/** Adds someone by email: someone in the org gets the role now; anyone else gets an invite link. */
	add = async () => {
		const share = this.share;
		const email = this.email.trim();
		if (!share || !email || this.emailError) return;
		this.addError = null;
		const outcome = await share.invite(email, this.role);
		if (!outcome) {
			this.addError = share.error;
			return;
		}
		this.email = "";
		toasts.show(outcome === "granted" ? `${email} is ${this.role === "editor" ? "an editor" : "a viewer"} of this project now` : `Invite made for ${email}: send them the link`);
	};

	copyInvite = async () => {
		const url = this.share?.inviteUrl;
		if (!url) return;
		if (await copyText(url)) toasts.show("Invite link copied");
		else toasts.show("Could not copy the invite link", "error");
	};
}

export const create = (ctx: SectionContext) => new ProjectMembersSystem(ctx.orgState);
