<script lang="ts" module>
	export interface BranchRow {
		id: string;
		part: number;
		branch: string;
		base: string;
		/** `[1/2] Resumable uploads: chunk routes`, what its pull request is titled. */
		title: string;
		status?: { label: string; tone: import("../Status.svelte").StatusTone };
	}
</script>

<script lang="ts">
	/*
	 * A repository with a follow-up worktree: its branches in the order they stack, each based on the one before, and
	 * what happens to the follow-up when the first changes and when it merges.
	 */
	import Button from "../Button.svelte";
	import Toggle from "../Toggle.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		repo: string;
		rows: BranchRow[];
		autoRebase: boolean;
		readonly?: boolean;
		/** "Rebased 2 min ago, part 1 got a review fix", when it is known. */
		lastMove?: string;
		ontoggle: (on: boolean) => void;
		onsee?: () => void;
	}

	let { repo, rows, autoRebase, readonly = false, lastMove, ontoggle, onsee }: Props = $props();
</script>

<section class="flex min-w-0 flex-col gap-3 px-5 py-4 max-sm:px-4" aria-label="Branches in {repo}" data-branches-panel={repo}>
	<h3 class="m-0 text-(length:--text-md)/(--lh) font-bold text-fg">Branches in <span class="font-mono">{repo}</span></h3>
	<div class="flex min-w-0 flex-col p-card">
		{#each rows as row (row.id)}
			<div class="flex min-w-0 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0" data-branch-row={row.branch} data-branch-part={row.part}>
				<span class="grid size-5 flex-none place-items-center rounded-full border border-line-strong text-(length:--text-sm)/(--lh) font-medium tabular-nums">{row.part}</span>
				<span class="flex min-w-0 flex-1 flex-col">
					<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{row.branch}</span>
					<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-branch-base>Based on {row.base}</span>
					<span class="truncate text-(length:--text-sm)/(--lh) text-fg" data-branch-title>{row.title}</span>
				</span>
				{#if row.status}<span class="flex flex-none text-(length:--text-sm)/(--lh)"><Status variant="plain" label={row.status.label} tone={row.status.tone} /></span>{/if}
			</div>
		{/each}
	</div>
	<div class="flex min-w-0 flex-col p-card">
		<div class="flex min-h-11 items-center gap-3 border-b border-line px-4 py-2 text-(length:--text-sm)/(--lh) text-fg" data-branch-auto-rebase={autoRebase ? "on" : "off"}>
			<span class="min-w-0 flex-1">When part 1 changes, rebase the follow-up on it</span>
			<Toggle label="When part 1 changes, rebase the follow-up on it" checked={autoRebase} disabled={readonly} onchange={ontoggle} />
		</div>
		{#if lastMove}
			<div class="flex min-h-11 items-center gap-3 border-b border-line px-4 py-2 text-(length:--text-sm)/(--lh) text-fg">
				<Icon name="refresh-cw" size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1">{lastMove}</span>
				{#if onsee}<Button variant="secondary" size="sm" onclick={onsee}>See what moved</Button>{/if}
			</div>
		{/if}
		<div class="flex min-h-11 items-center gap-3 px-4 py-2 text-(length:--text-sm)/(--lh) text-fg">
			<Icon name="git-pull-request" size={16} class="flex-none text-(--text-2)" />
			<span class="min-w-0 flex-1">When part 1 merges, the follow-up moves onto the base</span>
		</div>
	</div>
</section>
