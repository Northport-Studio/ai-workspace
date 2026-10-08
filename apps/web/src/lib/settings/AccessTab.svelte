<script lang="ts">
	/* Access: who can open this workspace. A summary here; changing it happens in Share, one press away. */
	import { untrack } from "svelte";
	import { Banner, Button, MemberRow, Pill, SettingsSection, ShareAccessRow, Spinner } from "@yard/shared/ui";
	import { ShareState } from "#lib/state/share.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** "Open Share": the settings dialog makes way for the Share dialog. */
		onshare: () => void;
	}

	let { session, onshare }: Props = $props();

	const share = untrack(() => new ShareState(session.workspace!.id));
	void share.load();

	const ROLE = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;
	const ACCESS = { edit: "Can edit", view: "Can view", none: "No access" } as const;
	const people = $derived((share.share?.members ?? []).filter((member) => member.role));
</script>

<SettingsSection title="Who has access" description={session.isOwner ? "People are invited and roles are changed in Share." : "Organization owners and admins decide who has access."}>
	{#snippet aside()}<Button variant="secondary" size="sm" onclick={onshare}>{session.isOwner ? "Open Share…" : "Show in Share…"}</Button>{/snippet}
	{#if share.error}<Banner tone="red">{share.error}</Banner>{/if}
	{#if share.loading}
		<div class="flex justify-center py-[18px]"><Spinner size={14} /></div>
	{:else if share.share}
		<div data-access-org>
			<ShareAccessRow label={`Anyone in ${share.share.orgName}`}><Pill tone={share.share.orgAccess === "none" ? "muted" : "accent"}>{ACCESS[share.share.orgAccess]}</Pill></ShareAccessRow>
		</div>
		<div class="flex flex-col gap-[10px] pt-[4px]" data-access-members>
			{#each people as member (member.userId)}
				<div data-member={member.email}>
					<MemberRow name={member.name} email={member.email} seed={member.userId}>
						{#snippet trailing()}<Pill tone={member.role === "owner" ? "official" : "muted"}>{ROLE[member.role!]}</Pill>{/snippet}
					</MemberRow>
				</div>
			{/each}
		</div>
	{/if}
</SettingsSection>
