<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Repository, e.g. `northport/atlas`. */
		repo: string;
		/** Title of the project that owns the worktree. */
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

<div class="flex items-center gap-[10px] rounded-control bg-surface px-[10px] py-[7px] font-mono text-small">
	<span class="min-w-0 flex-1 truncate text-fg" title="{repo} · {container}">{repo} · {container}</span>
	<span class="min-w-0 truncate text-fg-muted">{branch}</span>
	<span class="flex-none text-ok-text">+{additions}</span>
	<span class="flex-none text-danger-text">−{deletions}</span>
	<button
		type="button"
		disabled={actionDisabled}
		onclick={onaction}
		class={cx(
			"flex-none rounded-control border border-line-strong bg-transparent px-[9px] py-[3px] font-sans text-small text-fg transition-colors duration-100 hover:bg-surface-hover",
			actionDisabled && "opacity-50",
		)}
	>
		{actionLabel}
	</button>
</div>
