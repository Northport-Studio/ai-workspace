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

	let { commits, title = "WORKSPACE HISTORY", onrevert, onopen, canRevert = true, loading = false, empty = "No history yet." }: Props = $props();
</script>

<div class="flex flex-col whitespace-normal">
	<div class="flex items-center gap-[8px] px-[8px] pb-[8px] pt-[4px] font-mono text-small font-medium text-fg-muted">
		<span class="flex-1">{title}</span>
		{#if loading}<Spinner size={9} />{/if}
	</div>
	{#if commits.length === 0}
		<div class="px-[8px] pb-[6px] text-small text-fg-muted">{loading ? "Loading history…" : empty}</div>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each commits as commit (commit.sha)}
				<li class={cx("flex items-center gap-[8px] rounded-control px-[8px] py-[5px]", commit.isHead && "bg-accent-subtle", onopen && "hover:bg-surface-active")} aria-current={commit.isHead ? "true" : undefined}>
					{#snippet summary()}
						<span class="flex-none font-mono text-small text-accent-text">{commit.short}</span>
						<span class="min-w-0 flex-1 truncate text-small text-fg" title={commit.message}>{commit.message}</span>
						{#if commit.when}<span class="flex-none font-mono text-small text-fg-muted">{commit.when}</span>{/if}
					{/snippet}
					{#if onopen}
						<button type="button" class="flex min-w-0 flex-1 items-center gap-[8px] border-none bg-transparent p-0 text-left" aria-label="Show changes in {commit.short}" data-history-open={commit.sha} onclick={() => onopen(commit.sha)}>
							{@render summary()}
						</button>
					{:else}
						{@render summary()}
					{/if}
					{#if !commit.isHead && canRevert}
						<button
							type="button"
							onclick={() => onrevert(commit.sha)}
							aria-label="Revert to {commit.short}"
							class="flex-none rounded-control border border-white bg-transparent px-[8px] py-[2px] text-small text-fg transition-colors duration-100 hover:bg-surface-hover hover:text-fg"
						>
							Revert
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>
