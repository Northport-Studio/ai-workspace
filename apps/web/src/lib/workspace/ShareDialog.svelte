<script lang="ts">
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, MemberRow, Modal, Select, ShareAccessRow, Spinner, TextField, type SelectOption } from "@yard/shared/ui";
	import { copyText, errorText } from "#lib/state/nav.ts";
	import { ShareState, type GrantChoice, type OrgAccess, type ShareMember } from "#lib/state/share.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		orgName: string;
		onclose: () => void;
	}

	let { session, orgName, onclose }: Props = $props();

	const workspace = $derived(session.workspace!);
	/** On someone's personal runner everyone else is capped, whatever the organization says. */
	const personal = $derived(workspace.runner?.personal ?? null);
	// Only workspace owners (org owners and admins) change who has access; everyone else reads the list.
	const canManage = $derived(session.isOwner);
	// svelte-ignore state_referenced_locally
	const share = new ShareState(workspace.id);
	void share.load();

	let email = $state("");
	/** What the person being invited may do. */
	let inviteRole = $state<"editor" | "viewer">("editor");
	let accessBusy = $state(false);

	const ROLE_OPTIONS: SelectOption[] = [
		{ value: "editor", label: "Editor" },
		{ value: "viewer", label: "Viewer" },
		{ value: "none", label: "No access" },
	];
	const INVITE_OPTIONS: SelectOption[] = [
		{ value: "editor", label: "Editor" },
		{ value: "viewer", label: "Viewer" },
	];
	const OWNER_OPTIONS: SelectOption[] = [{ value: "owner", label: "Owner" }];
	const ACCESS_OPTIONS: SelectOption[] = [
		{ value: "edit", label: "Can edit" },
		{ value: "view", label: "Can view" },
		{ value: "none", label: "No access" },
	];

	const isAdmin = (member: ShareMember) => member.orgRole === "owner" || member.orgRole === "admin";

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
		if (choice === "none" && after.role) session.toast(`${member.name} still has access through "Anyone in ${orgName}"`);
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
</script>

<Modal width={520} label={`Share "${workspace.name}"`} {onclose}>
	<div class="contents" data-dialog="share">
		<DialogHeader title={`Share "${workspace.name}"`} description={`People in ${orgName} with access can open the canvas, projects and chats.`} gap={8} />
		<DialogBody class="gap-[10px] py-[8px]">
			{#if canManage}
				<div class="flex gap-[8px]">
					<TextField value={email} type="email" name="share-email" size="sm" class="min-w-0 flex-1 [&_input]:!px-[11px] [&_input]:!py-[9px] [&_input]:!text-small [&>span]:!rounded-panel" placeholder="Email address" oninput={(value) => (email = value)} onenter={invite} />
					<Select size="sm" label="Role for the person you invite" hideLabel class="flex-none [&>button]:h-full [&>button]:rounded-panel!" value={inviteRole} options={INVITE_OPTIONS} onchange={(value) => (inviteRole = value as "editor" | "viewer")} />
					<!-- Never greyed out, as in the design: with nothing typed it does nothing. -->
					<Button variant="primary" size="sm" class="!px-[14px]" loading={share.inviting} onclick={invite}>Invite</Button>
				</div>
			{:else}
				<p class="m-0 text-small text-fg-muted">Organization owners and admins decide who has access.</p>
			{/if}
			{#if share.inviteUrl}
				<div class="flex flex-col gap-[6px]" data-share-invited>
					<span class="text-small text-fg-muted">Invited. They join {orgName} and get this workspace when they open the link:</span>
					<div class="flex items-center gap-[8px] rounded-panel border border-accent bg-accent-subtle p-[10px]">
						<code class="min-w-0 flex-1 select-all truncate rounded-control bg-bg px-[10px] py-[8px] font-mono text-small text-fg" title={share.inviteUrl}>{share.inviteUrl}</code>
						<Button variant="secondary" size="sm" onclick={copyInvite}>Copy</Button>
					</div>
					<span class="text-small text-fg-muted">This link is shown once.</span>
				</div>
			{/if}
			{#if share.error}<Banner tone="red">{share.error}</Banner>{/if}
			{#if personal}
				<div data-share-personal-runner>
					<Banner>
						Runs on {personal.ownerName}'s personal runner:
						{personal.othersCanEdit ? "others can edit, but only they can manage it." : "others can view it, not edit it."}
					</Banner>
				</div>
			{/if}

			{#if share.loading}
				<div class="flex justify-center py-[18px]"><Spinner size={14} /></div>
			{:else if share.share}
				<div class="flex flex-col gap-[10px]" data-share-members>
					{#each share.share.members as member (member.userId)}
						<div data-member={member.email}>
							<MemberRow name={member.name} email={member.email} seed={member.userId}>
								{#snippet trailing()}
									{#if isAdmin(member)}
										<span role="group" aria-label={`Role of ${member.name}`}><Select size="sm" value={member.role ?? "owner"} options={member.role === "viewer" || member.role === "editor" ? ROLE_OPTIONS : OWNER_OPTIONS} disabled onchange={() => {}} /></span>
									{:else}
										<span role="group" aria-label={`Role of ${member.name}`}><Select size="sm" value={member.role ?? "none"} options={ROLE_OPTIONS} disabled={!canManage} onchange={(value) => setRole(member, value)} /></span>
									{/if}
								{/snippet}
							</MemberRow>
						</div>
					{/each}
				</div>
				<div data-share-org-access role="group" aria-label={`Access for anyone in ${share.share.orgName}`}>
					<ShareAccessRow label={`Anyone in ${share.share.orgName}`}>
						<Select size="sm" class="[&>button]:bg-surface" value={share.share.orgAccess} options={ACCESS_OPTIONS} disabled={!canManage || accessBusy} onchange={setAccess} />
					</ShareAccessRow>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter justify="between">
			<Button variant="secondary" size="sm" class="!border-line-strong" onclick={copyLink}>Copy link</Button>
			<Button variant="primary" size="sm" class="!px-[14px]" onclick={() => onclose()}>Done</Button>
		</DialogFooter>
	</div>
</Modal>
