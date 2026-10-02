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

	const ROW = "flex w-full flex-col gap-[2px] rounded-[7px] border-none px-[10px] py-[7px] text-left transition-colors duration-100";
	const row = (value: string) => cx(ROW, selected === value ? "bg-accent/13" : "bg-transparent hover:bg-white/3");
</script>

<div class="flex flex-col gap-[2px]" role="listbox" aria-label="Commits" tabindex="-1" onkeydown={(e) => rovingKeydown(e, "[role=option]")}>
	{#if dirtyCount > 0}
		<button type="button" role="option" aria-selected={selected === "uncommitted"} class={row("uncommitted")} onclick={() => onselect("uncommitted")}>
			<span class="flex items-center gap-[8px]">
				<span class="h-[7px] w-[7px] flex-none rounded-full bg-amber"></span>
				<span class="min-w-0 flex-1 truncate text-[12.5px] text-fg-2">Uncommitted changes</span>
				<span class="flex-none rounded-[5px] bg-amber-tint/14 px-[6px] py-[1px] font-mono text-[10.5px] text-amber">{dirtyCount}</span>
			</span>
		</button>
	{/if}
	<button type="button" role="option" aria-selected={selected === "all"} class={row("all")} onclick={() => onselect("all")}>
		<span class="flex items-center gap-[8px]">
			<span class="min-w-0 flex-1 truncate text-[12.5px] text-fg-2">All changes</span>
			<span class="flex-none font-mono text-[11px] text-fg-5">{commits.length} commit{commits.length === 1 ? "" : "s"}</span>
		</span>
	</button>
	{#each commits as commit (commit.sha)}
		<button type="button" role="option" aria-selected={selected === commit.sha} class={row(commit.sha)} onclick={() => onselect(commit.sha)}>
			<span class="flex items-baseline gap-[8px]">
				<span class="flex-none font-mono text-[11px] text-accent-text">{commit.short}</span>
				<span class="min-w-0 flex-1 truncate text-[12.5px] text-fg-2">{commit.message}</span>
			</span>
			<span class="truncate text-[11px] text-fg-5">{commit.author} · {commit.when}</span>
		</button>
	{:else}
		<span class="px-[10px] py-[7px] text-[12px] text-fg-5">No commits yet</span>
	{/each}
</div>
