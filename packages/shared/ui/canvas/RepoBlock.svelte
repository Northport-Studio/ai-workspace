<script lang="ts">
	import Badge from "../Badge.svelte";
	import Spinner from "../Spinner.svelte";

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
		onexplore: () => void;
	}

	let { name, branch, highlights, worktrees, syncing = false, error = null, onexplore }: Props = $props();
</script>

<div class="relative rounded-[12px] border border-line-soft bg-surface-3 leading-[normal]">
	<div class="flex items-center gap-[8px] border-b border-line-faint px-[12px] py-[10px]">
		<Badge class="px-[5px]!">REPO</Badge>
		<span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{name}</span>
	</div>
	<div class="flex flex-col gap-[4px] px-[12px] py-[9px] font-mono text-[11px] text-fg-4">
		{#if error}
			<span class="break-words text-red-text">{error}</span>
		{:else if syncing}
			<span class="flex items-center gap-[7px]"><Spinner size={10} />cloning…</span>
		{:else}
			<span>{branch} · read-only on the workspace</span>
		{/if}
		<span>{highlights} highlight(s) · {worktrees} container worktree(s)</span>
	</div>
	<div data-nodrag="1" class="px-[12px] pb-[11px]">
		<button
			type="button"
			class="rounded-[6px] border border-line-3 bg-transparent px-[9px] py-[5px] text-[11.5px] text-fg hover:bg-hover-3 disabled:opacity-50"
			disabled={syncing}
			onclick={() => onexplore()}
		>
			Explore &amp; extract files ⤢
		</button>
	</div>
</div>
