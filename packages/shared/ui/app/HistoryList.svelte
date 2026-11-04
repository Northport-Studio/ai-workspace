<script lang="ts" module>
	export interface HistoryCommit {
		sha: string;
		/** Abbreviated hash shown in the list. */
		short: string;
		message: string;
		isHead: boolean;
		/** Relative time, e.g. `2m ago`. */
		when?: string;
	}
</script>

<script lang="ts">
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";

	interface Props {
		commits: HistoryCommit[];
		title?: string;
		onrevert: (sha: string) => void;
		/** A commit was clicked: show what it changed. Without it the rows are plain text. */
		onopen?: (sha: string) => void;
		/** Whether this person may revert. Viewers get the list without the Revert buttons. */
		canRevert?: boolean;
		loading?: boolean;
		/** Text shown when there are no commits. */
		empty?: string;
	}

	let { commits, title = "Workspace history", onrevert, onopen, canRevert = true, loading = false, empty = "No history yet." }: Props = $props();
</script>

<div class="flex flex-col whitespace-normal">
	<div class="flex items-center gap-2 px-2 pb-2 pt-1 text-small font-medium text-fg-muted">
		<span class="flex-1">{title}</span>
		{#if loading}<Spinner size={14} />{/if}
	</div>
	{#if commits.length === 0}
		<div class="px-[8px] pb-[6px] text-small text-fg-muted">{loading ? "Loading history…" : empty}</div>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each commits as commit (commit.sha)}
				<li {...resourceDrag({ kind: "repo-commit", id: commit.sha, label: `${commit.short} ${commit.message}` })} class={cx("group relative flex min-h-9 cursor-grab items-center gap-2 rounded-control px-2 py-1", commit.isHead ? "bg-accent-subtle" : onopen && "hover:bg-surface-hover")} aria-current={commit.isHead ? "true" : undefined}>
					<DragHandle />
					{#snippet summary()}
						<span class="flex-none font-mono text-small text-fg-muted">{commit.short}</span>
						<span class="min-w-0 flex-1 truncate text-body text-fg" title={commit.message}>{commit.message}</span>
						{#if commit.when}<span class="flex-none text-small text-fg-muted">{commit.when}</span>{/if}
					{/snippet}
					{#if onopen}
						<button type="button" class="flex min-h-7 min-w-0 flex-1 items-center gap-2 border-none bg-transparent p-0 text-left" aria-label="Show changes in {commit.short}" data-history-open={commit.sha} onclick={() => onopen(commit.sha)}>
							{@render summary()}
						</button>
					{:else}
						{@render summary()}
					{/if}
					{#if !commit.isHead && canRevert}
						<Button variant="secondary" size="sm" label="Revert to {commit.short}" onclick={() => onrevert(commit.sha)}>Revert</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>
