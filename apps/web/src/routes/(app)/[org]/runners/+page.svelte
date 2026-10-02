<script lang="ts">
	import { Button, EmptyState, PageHeader } from "@horus/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const org = getOrgState();
	const NOT_YET = "Runner registration is not available yet";
</script>

<svelte:head><title>Runners · {org.org?.name ?? "Horus"}</title></svelte:head>

<div class="contents" data-page="runners">
	<PageHeader
		title="Runners"
		description="Runners host workspace files, containers, worktrees and terminals. The API only brokers: auth, database, signed upload URLs. If a runner goes offline, its workspaces become read-only from persistent storage."
	>
		{#snippet action()}
			<!-- The wrapper carries the tooltip: a disabled button ignores the pointer. -->
			<span title={NOT_YET} class="inline-flex"><Button variant="outline" class="font-semibold" disabled title={NOT_YET}>+ Register runner</Button></span>
		{/snippet}
	</PageHeader>

	<EmptyState class="rounded-[14px]! p-[18px]! text-[13px]!">No runners registered.</EmptyState>
</div>
