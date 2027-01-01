<script lang="ts">
	/*
	 * `#m-branch-new` (plan O, O7): "+ Worktree" on the repos card, one row per repository ("From main in shed-web").
	 * A worktree belongs to an item, so each row starts a new item in that repository. Stateless.
	 */
	import { Button, Menu, MenuItem } from "@yard/shared/ui";

	interface Props {
		rows: { id: string; label: string }[];
		disabled?: boolean;
		onselect: (repo: string) => void;
	}

	let { rows, disabled = false, onselect }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the open menu's button
</script>

<Button size="sm" variant="ghost" icon="plus" disabled={disabled || rows.length === 0} haspopup="menu" expanded={!!anchor} onclick={(e) => (anchor = anchor ? null : (e.currentTarget as HTMLElement))} data-branch-new>Worktree</Button>
{#if anchor}
	<Menu {anchor} placement="bottom-end" label="New worktree" onclose={() => (anchor = null)} data={{ "m-branch-new": "" }}>
		{#each rows as row (row.id)}
			<MenuItem icon="git-branch" onselect={() => onselect(row.id)}>{row.label}</MenuItem>
		{/each}
	</Menu>
{/if}
