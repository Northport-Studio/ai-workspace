<script lang="ts" module>
	/** One row of the repository's top level, shown when the block is tall enough to have room for it. */
	export interface RepoBlockRow {
		path: string;
		name: string;
		dir: boolean;
		/** Has a highlight (filled star). */
		highlighted?: boolean;
	}
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** `owner/name`. */
		name: string;
		branch: string;
		/** Number of highlights set in the explorer. */
		highlights: number;
		/** Number of container worktrees made from this repo. */
		worktrees: number;
		/** The runner is still cloning. */
		syncing?: boolean;
		/** Clone or fetch error, shown instead of the branch line. */
		error?: string | null;
		/** Files and folders at the top of the repository. Given for a block with a height of its own: the list takes the room and scrolls. */
		rows?: RepoBlockRow[];
		/** Shown in place of the rows while there are none: `Loading files…`, or why they could not be listed. */
		rowsNote?: string;
		onexplore: () => void;
	}

	let { name, branch, highlights, worktrees, syncing = false, error = null, rows, rowsNote, onexplore }: Props = $props();
</script>

<div class="relative flex h-full flex-col overflow-hidden rounded-[12px] border border-line-soft bg-surface-3 leading-[normal]">
	<div class="flex flex-none items-center gap-[8px] border-b border-line-faint px-[12px] py-[10px]">
		<Badge class="px-[5px]!">REPO</Badge>
		<span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{name}</span>
	</div>
	<div class="flex flex-none flex-col gap-[4px] px-[12px] py-[9px] font-mono text-[11px] text-fg-4">
		{#if error}
			<span class="break-words text-red-text">{error}</span>
		{:else if syncing}
			<span class="flex items-center gap-[7px]"><Spinner size={10} />cloning…</span>
		{:else}
			<span>{branch} · read-only on the workspace</span>
		{/if}
		<span>{highlights} highlight(s) · {worktrees} container worktree(s)</span>
	</div>
	{#if rows}
		<div class="mx-[8px] mb-[9px] flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-[8px] border border-line-dim bg-input px-[6px] py-[5px] font-mono text-[11.5px] leading-[1.75]">
			{#each rows as row (row.path)}
				<span class={cx("flex flex-none items-center gap-[6px]", row.dir ? "text-fg-3" : "text-fg-2")}>
					<span class={cx("w-[12px] flex-none text-center font-sans text-[11px]", row.highlighted ? "text-star" : "text-fg-7")} aria-hidden="true">{row.highlighted ? "★" : row.dir ? "▸" : "·"}</span>
					<span class="min-w-0 flex-1 truncate">{row.name}{row.dir ? "/" : ""}</span>
				</span>
			{:else}
				<span class="px-[4px] text-[11px] text-fg-5">{rowsNote ?? "No files"}</span>
			{/each}
		</div>
	{/if}
	<!-- Not `disabled` while cloning: a disabled button swallows the press, and the block must still move by it. -->
	<div class="flex-none px-[12px] pb-[11px]">
		<button
			type="button"
			aria-disabled={syncing}
			class={cx("rounded-[6px] border border-line-3 bg-transparent px-[9px] py-[5px] text-[11.5px] text-fg", syncing ? "cursor-grab opacity-50" : "hover:bg-hover-3")}
			onclick={() => {
				if (!syncing) onexplore();
			}}
		>
			Explore &amp; extract files ⤢
		</button>
	</div>
</div>
