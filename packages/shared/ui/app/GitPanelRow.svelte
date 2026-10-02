<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Repository, e.g. `northport/atlas`. */
		repo: string;
		/** Title of the container that owns the worktree. */
		container: string;
		branch: string;
		additions: number;
		deletions: number;
		/** `Open PR` or `View diff`. */
		actionLabel: string;
		actionDisabled?: boolean;
		onaction: () => void;
	}

	let { repo, container, branch, additions, deletions, actionLabel, actionDisabled = false, onaction }: Props = $props();
</script>

<div class="flex items-center gap-[10px] rounded-[7px] bg-surface-2 px-[10px] py-[7px] font-mono text-[12px]">
	<span class="min-w-0 flex-1 truncate text-fg-2" title="{repo} · {container}">{repo} · {container}</span>
	<span class="min-w-0 truncate text-fg-4">{branch}</span>
	<span class="flex-none text-green">+{additions}</span>
	<span class="flex-none text-red">−{deletions}</span>
	<button
		type="button"
		disabled={actionDisabled}
		onclick={onaction}
		class={cx(
			"flex-none rounded-[5px] border border-line-3 bg-transparent px-[9px] py-[3px] font-sans text-[11px] text-fg transition-colors duration-100 hover:bg-white/4",
			actionDisabled && "opacity-50",
		)}
	>
		{actionLabel}
	</button>
</div>
