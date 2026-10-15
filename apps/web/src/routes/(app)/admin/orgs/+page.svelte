<script lang="ts">
	import { onMount } from "svelte";
	import { EmptyState, SettingsHeading, SettingsListRow, Skeleton } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadOrgs());
</script>

<SettingsHeading first title="Organizations" description="Names and counts only. Admins of this instance do not get into organizations' workspaces." />
{#if !admin.orgs}
	<Skeleton width={240} />
{:else if admin.orgs.length === 0}
	<EmptyState title="No organizations yet">They appear here when people set one up.</EmptyState>
{:else}
	<div class="flex flex-col gap-[6px]" data-admin-orgs>
		{#each admin.orgs as o (o.id)}
			<SettingsListRow title={o.name} meta="/{o.slug}, {o.plan.name}{o.plan.version ? ` v${o.plan.version}` : ''}{o.grandfathered ? ' (earlier terms)' : ''}, {o.members} {o.members === 1 ? 'member' : 'members'}, {o.workspaces} workspaces, {o.runners} runners, created {relativeTime(o.createdAt)}" />
		{/each}
	</div>
{/if}
