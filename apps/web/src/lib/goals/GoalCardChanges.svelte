<script lang="ts">
	/* Changes of a card beside the board: what its worktrees changed, in short. The project's page has the rest. */
	import { EmptyState, Icon, Spinner } from "@yard/shared/ui";
	import type { GoalBoardSystem } from "./board.svelte.ts";

	let { board }: { board: GoalBoardSystem } = $props();
	const git = $derived(board.changes.git);
</script>

<div class="flex min-w-0 flex-col gap-2" data-report-changes>
	{#if !board.changes.worktrees.length}
		<EmptyState>No worktrees yet. Its changes show here once its work starts.</EmptyState>
	{:else if git && !git.loaded}
		<div class="flex items-center gap-2 text-small text-fg-muted"><Spinner size={14} />Reading its changes…</div>
	{:else}
		{#each board.changes.worktrees as repo (repo.linkId)}
			<div class="flex min-w-0 items-center gap-2 text-small" data-report-repo={repo.slug}>
				<Icon name="branch" size={14} class="flex-none" /><span class="min-w-0 flex-1 truncate font-mono">{repo.slug}</span>
				<span class="flex-none text-ok-text">+{repo.additions ?? 0}</span><span class="flex-none text-danger-text">-{repo.deletions ?? 0}</span>
			</div>
		{/each}
		{#if git?.files.length}
			<ul class="m-0 flex min-w-0 list-none flex-col rounded-panel border border-line p-0">
				{#each git.files as file (file.path)}
					<li class="flex min-w-0 items-center gap-2 border-b border-line px-3 py-1.5 text-small last:border-b-0" data-report-file={file.path}>
						<span class="w-3 flex-none font-mono text-fg-muted">{file.status}</span><span class="min-w-0 flex-1 truncate font-mono" title={file.path}>{file.path}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<EmptyState>Nothing changed yet.</EmptyState>
		{/if}
	{/if}
</div>
