/** The Share dialog's system: who has access, inviting, and copying the links. Call while the component starts. */
import { copyText, errorText } from "#lib/format/nav.ts";
import { ShareState, type GrantChoice, type OrgAccess, type ShareMember } from "#lib/state/share.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export function shareDialog(props: () => { session: WorkspaceSession; orgName: string }) {
	const session = $derived(props().session);
	const workspace = $derived(session.workspace!);
	/** On someone's personal runner everyone else is capped, whatever the organization says. */
	const personal = $derived(workspace.runner?.personal ?? null);
	// Only workspace owners (org owners and admins) change who has access; everyone else reads the list.
	const canManage = $derived(session.isOwner);
	const share = new ShareState(workspace.id);
	void share.load();

	let email = $state("");
	/** What the person being invited may do. */
	let inviteRole = $state<"editor" | "viewer">("editor");
	let accessBusy = $state(false);

	async function invite() {
		const address = email.trim();
		if (!address || share.inviting) return;
		const role = inviteRole;
		const outcome = await share.invite(address, role);
		if (!outcome) return;
		email = "";
		if (outcome === "granted") session.toast(`${address} can now ${role === "viewer" ? "view" : "edit"} this workspace`);
	}

	async function setRole(member: ShareMember, choice: string) {
		const after = await share.setRole(member.userId, choice as GrantChoice);
		if (!after) return;
		// Clearing someone's own grant leaves them with whatever the whole organization gets.
		if (choice === "none" && after.role) session.toast(`${member.name} still has access through "Anyone in ${props().orgName}"`);
	}

	async function setAccess(value: string) {
		accessBusy = true;
		try {
			await session.update({ orgAccess: value as OrgAccess });
			await share.load();
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			accessBusy = false;
		}
	}

	async function copyInvite() {
		if (share.inviteUrl && (await copyText(share.inviteUrl))) session.toast("Invite link copied");
		else session.toast("Copy failed. Select the link and copy it by hand.", "error");
	}

	async function copyLink() {
		if (await copyText(location.href)) session.toast("Link copied");
		else session.toast("Copy failed. Copy the address from the browser instead.", "error");
	}

	return {
		share,
		get workspace() { return workspace; },
		get personal() { return personal; },
		get canManage() { return canManage; },
		get email() { return email; },
		set email(value) { email = value; },
		get inviteRole() { return inviteRole; },
		set inviteRole(value) { inviteRole = value; },
		get accessBusy() { return accessBusy; },
		invite, setRole, setAccess, copyInvite, copyLink,
	};
}
