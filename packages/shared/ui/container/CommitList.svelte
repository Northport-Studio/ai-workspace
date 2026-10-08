<script lang="ts" module>
	export interface CommitListItem {
		sha: string;
		short: string;
		message: string;
		author: string;
		/** Relative time, already formatted: "2h ago". */
		when: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import { rovingKeydown } from "./roving.ts";

	interface Props {
		commits: CommitListItem[];
		/** "all", "uncommitted" or a commit sha. */
		selected: string;
		/** Number of changed files not yet committed; 0 hides the pinned row. */
		dirtyCount: number;
		onselect: (value: string) => void;
	}

	let { commits, selected, dirtyCount, onselect }: Props = $props();

	const ROW = "flex w-full flex-col gap-[2px] rounded-control border-none px-[10px] py-[7px] text-left transition-colors duration-100";
	const row = (value: string) => cx(ROW, selected === value ? "bg-accent-subtle" : "bg-transparent hover:bg-surface-hover");
</script>

<div class="flex flex-col gap-[2px]" role="listbox" aria-label="Commits" tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=option]")}>
	{#if dirtyCount > 0}
		<button type="button" role="option" aria-selected={selected === "uncommitted"} class={row("uncommitted")} onclick={() => onselect("uncommitted")}>
			<span class="flex items-center gap-[8px]">
				<span class="h-[7px] w-[7px] flex-none rounded-full bg-warn"></span>
				<span class="min-w-0 flex-1 truncate text-small text-fg">Uncommitted changes</span>
				<span class="flex-none rounded-control bg-warn-bg px-[6px] py-[1px] font-mono text-small text-warn-text">{dirtyCount}</span>
			</span>
		</button>
	{/if}
	<button type="button" role="option" aria-selected={selected === "all"} class={row("all")} onclick={() => onselect("all")}>
		<span class="flex items-center gap-[8px]">
			<span class="min-w-0 flex-1 truncate text-small text-fg">All changes</span>
			<span class="flex-none font-mono text-small text-fg-muted">{commits.length} commit{commits.length === 1 ? "" : "s"}</span>
		</span>
	</button>
	{#each commits as commit (commit.sha)}
		<button type="button" role="option" aria-selected={selected === commit.sha} class={row(commit.sha)} onclick={() => onselect(commit.sha)}>
			<span class="flex items-baseline gap-[8px]">
				<span class="flex-none font-mono text-small text-accent-text">{commit.short}</span>
				<span class="min-w-0 flex-1 truncate text-small text-fg">{commit.message}</span>
			</span>
			<span class="truncate text-small text-fg-muted">{commit.author} · {commit.when}</span>
		</button>
	{:else}
		<span class="px-[10px] py-[7px] text-small text-fg-muted">No commits yet</span>
	{/each}
</div>
