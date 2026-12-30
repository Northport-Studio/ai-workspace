<script lang="ts">
	import Button from "../Button.svelte";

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

<div class="flex items-center gap-2.5 rounded-(--r-2) bg-(--panel) px-2.5 py-1.5 text-(length:--text-sm)/(--lh)">
	<span class="flex min-w-0 flex-1 items-baseline gap-2" title="{repo}, {container}">
		<span class="min-w-0 truncate font-mono text-fg">{repo}</span>
		<span class="min-w-0 truncate text-(--text-2)">{container}</span>
	</span>
	<span class="min-w-0 truncate font-mono text-(--text-2)">{branch}</span>
	<span class="flex-none font-mono text-ok-text" aria-label="{additions} lines added">+{additions}</span>
	<span class="flex-none font-mono text-danger-text" aria-label="{deletions} lines removed">−{deletions}</span>
	<Button variant="secondary" size="sm" disabled={actionDisabled} onclick={() => onaction()}>{actionLabel}</Button>
</div>
