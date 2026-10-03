<script lang="ts">
	import { onMount } from "svelte";
	import { SettingsHeading, Skeleton, StatTile } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";

	onMount(() => void admin.loadOverview());
	const o = $derived(admin.overview);
</script>

<SettingsHeading first title="Overview" description="Across every organization on this instance." />
{#if !o}
	<Skeleton width={240} />
{:else}
	<div class="grid grid-cols-2 gap-[10px] min-[700px]:grid-cols-4" data-admin-overview>
		<a href="/admin/users" class="contents"><StatTile label="People" value={String(o.users)} /></a>
		<a href="/admin/orgs" class="contents"><StatTile label="Organizations" value={String(o.orgs)} detail="{o.workspaces} workspaces" /></a>
		<a href="/admin/runners" class="contents"><StatTile label="Runners online" value="{o.runners.online} of {o.runners.total}" detail={o.runners.pendingDevices ? `${o.runners.pendingDevices} waiting for a machine decision` : undefined} /></a>
		<a href="/admin/usage" class="contents"><StatTile label="Agent turns" value={String(o.turnsLastDay)} detail="last 24 hours" /></a>
		<a href="/admin/feedback" class="contents"><StatTile label="New feedback" value={String(o.openFeedback)} /></a>
		<a href="/admin/email" class="contents"><StatTile label="Failed emails" value={String(o.failedEmailsLastDay)} detail="last 24 hours" /></a>
	</div>
{/if}
