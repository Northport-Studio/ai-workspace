<script lang="ts">
	/* Access: who can open this workspace. Owners change a member's role here; inviting and org-wide access happen in Share, one press away. */
	import { Banner, Button, MemberRow, Select, SettingsSection, ShareAccessRow, Spinner, Tag } from "@yard/shared/ui";
	import type { GrantChoice } from "#lib/state/share.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { accessTab, canChangeGrant, grantOptions, grantValue } from "./access-tab.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** "Open Share": the settings dialog makes way for the Share dialog. */
		onshare: () => void;
	}

	let { session, onshare }: Props = $props();

	const tab = accessTab(() => session);
	const share = tab.share;

	const ROLE = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;
	const ACCESS = { edit: "Can edit", view: "Can view", none: "No access" } as const;
	const people = $derived(tab.people);
</script>

<SettingsSection title="Who has access" description={session.isOwner ? "Change a member's role here; invite people and set the organization's access in Share." : "Organization owners and admins decide who has access."}>
	{#snippet aside()}<Button variant="secondary" size="sm" onclick={onshare}>{session.isOwner ? "Open Share…" : "Show in Share…"}</Button>{/snippet}
	{#if share.error}<Banner tone="red">{share.error}</Banner>{/if}
	{#if share.loading}
		<div class="flex justify-center py-[18px]"><Spinner size={14} /></div>
	{:else if share.share}
		<div data-access-org>
			<ShareAccessRow label={`Anyone in ${share.share.orgName}`}><Tag>{ACCESS[share.share.orgAccess]}</Tag></ShareAccessRow>
		</div>
		<div class="flex flex-col gap-[10px] pt-[4px]" data-access-members>
			{#each people as member (member.userId)}
				<div data-member={member.email}>
					<MemberRow name={member.name} email={member.email} seed={member.userId}>
						{#snippet trailing()}
							{#if session.isOwner && canChangeGrant(member)}
								<Select size="sm" label={`Role of ${member.name} on this project`} hideLabel value={grantValue(member)} options={grantOptions(share.share!.orgAccess)} disabled={tab.busy !== null} onchange={(v) => void tab.setRole(member, v as GrantChoice)} />
							{:else}
								<Tag>{ROLE[member.role!]}</Tag>
							{/if}
						{/snippet}
					</MemberRow>
				</div>
			{/each}
		</div>
	{/if}
</SettingsSection>
