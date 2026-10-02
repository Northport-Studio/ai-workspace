<script lang="ts">
	import { page } from "$app/state";
	import { Button, EmptyState, PageHeader, WorkspaceCard } from "@horus/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	/** What a card shows. The workspaces phase fills this list from the API. */
	interface WorkspaceSummary {
		id: string;
		title: string;
		runner: string;
		runnerOnline: boolean;
		blocks: number;
		repos: number;
		containers: number;
		agentWorking: boolean;
		updated: string;
	}

	const org = getOrgState();
	const base = $derived(`/${page.params.org ?? ""}`);
	const workspaces: WorkspaceSummary[] = [];
	const NEEDS_RUNNER = "Available once a runner is registered";
</script>

<svelte:head><title>Workspaces · {org.org?.name ?? "Horus"}</title></svelte:head>

<div class="contents" data-page="workspaces">
	<PageHeader title="Workspaces" description="One per project. The canvas persists like a design file; containers come and go for each task.">
		{#snippet action()}
			<!-- The wrapper carries the tooltip: a disabled button ignores the pointer. -->
			<span title={NEEDS_RUNNER} class="inline-flex"><Button disabled title={NEEDS_RUNNER}>+ New workspace</Button></span>
		{/snippet}
	</PageHeader>

	{#if workspaces.length === 0}
		<EmptyState class="rounded-[14px]! p-[18px]! text-[13px]!">
			No workspaces yet. Register a runner, then create a workspace for your first project.
			{#snippet action()}<a href="{base}/runners" class="text-[13px] hover:text-accent-link-hover">Go to Runners →</a>{/snippet}
		</EmptyState>
	{:else}
		<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
			{#each workspaces as w (w.id)}
				<WorkspaceCard href="{base}/{w.id}" title={w.title} runner={w.runner} runnerOnline={w.runnerOnline} blocks={w.blocks} repos={w.repos} containers={w.containers} agentWorking={w.agentWorking} updated={w.updated} />
			{/each}
		</div>
	{/if}
</div>
