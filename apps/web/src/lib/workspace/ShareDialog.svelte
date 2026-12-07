<script lang="ts">
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, MemberRow, Modal, Select, ShareAccessRow, Spinner, TextField, type SelectOption } from "@yard/shared/ui";
	import type { ShareMember } from "#lib/state/share.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { shareDialog } from "./share-dialog.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		orgName: string;
		onclose: () => void;
	}

	let { session, orgName, onclose }: Props = $props();

	const dialog = shareDialog(() => ({ session, orgName }));
	const workspace = $derived(dialog.workspace);
	const personal = $derived(dialog.personal);
	const canManage = $derived(dialog.canManage);
	const share = dialog.share;
	const { invite, setRole, setAccess, copyInvite, copyLink } = dialog;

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
</script>

<Modal width={520} label={`Share "${workspace.name}"`} {onclose}>
	<div class="contents" data-dialog="share">
		<DialogHeader title={`Share "${workspace.name}"`} description={`People in ${orgName} with access can open the canvas, projects and chats.`} gap={8} />
		<DialogBody class="gap-[10px] py-[8px]">
			{#if canManage}
				<div class="flex gap-[8px]">
					<TextField value={dialog.email} type="email" name="share-email" size="sm" class="min-w-0 flex-1 [&_input]:!px-[11px] [&_input]:!py-[9px] [&_input]:!text-small [&>span]:!rounded-panel" placeholder="Email address" oninput={(value) => (dialog.email = value)} onenter={invite} />
					<Select size="sm" label="Role for the person you invite" hideLabel class="flex-none [&>button]:h-full [&>button]:rounded-panel!" value={dialog.inviteRole} options={INVITE_OPTIONS} onchange={(value) => (dialog.inviteRole = value as "editor" | "viewer")} />
					<!-- Never greyed out, as in the design: with nothing typed it does nothing. -->
					<Button variant="primary" size="sm" class="!px-[14px]" loading={share.inviting} onclick={invite}>Invite</Button>
				</div>
			{:else}
				<p class="m-0 text-small text-fg-muted">Organization owners and admins decide who has access.</p>
			{/if}
			{#if share.inviteUrl}
				<div class="flex flex-col gap-[6px]" data-share-invited>
					<span class="text-small text-fg-muted">Invited. They join {orgName} and get this workspace when they open the link:</span>
					<div class="flex items-center gap-[8px] rounded-panel border border-accent-text bg-accent-subtle p-[10px]">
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
						Runs on {personal.ownerName}'s personal computer:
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
						<Select size="sm" class="[&>button]:bg-surface" value={share.share.orgAccess} options={ACCESS_OPTIONS} disabled={!canManage || dialog.accessBusy} onchange={setAccess} />
					</ShareAccessRow>
				</div>
				<!-- Nothing inside a workspace is kept from its members: every board, tab, doc and chat is open to them. -->
				<p class="m-0 text-small text-fg-muted" data-share-open-note>
					Everyone here sees every board, doc and chat in this workspace. To keep something from someone, put it in another workspace.
					<a class="text-accent-text underline underline-offset-2" href="/docs/features/sharing-and-roles#canvases-and-docs">How sharing works</a>
				</p>
			{/if}
		</DialogBody>
		<DialogFooter justify="between">
			<Button variant="secondary" size="sm" class="!border-line-strong" onclick={copyLink}>Copy link</Button>
			<Button variant="secondary" size="sm" onclick={() => onclose()}>Done</Button>
		</DialogFooter>
	</div>
</Modal>
