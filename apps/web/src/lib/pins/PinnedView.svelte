<script lang="ts">
	/*
	 * The Pinned page (W25): the person's pins, the org's first, then each project's, as Pane cards (`PinsCard`). Rows
	 * drag to a new place in their card; a link or an object's key dropped on a card pins it there. Stateless: the
	 * groups and the actions are `PinsPage`'s.
	 */
	import { EmptyState, PinsCard, type PinnedRow } from "@yard/shared/ui";
	import type { PinGroup } from "./pins-model.ts";

	interface Props {
		groups: PinGroup[];
		loading?: boolean;
		error?: string | null;
		onopen: (row: PinnedRow) => void;
		onunpin: (group: string, row: PinnedRow) => void;
		onmove: (group: string, id: string, to: number) => void;
		ondrop: (group: string, text: string) => void;
	}

	let { groups, loading = false, error = null, onopen, onunpin, onmove, ondrop }: Props = $props();

	const count = $derived(groups.reduce((n, g) => n + g.rows.length, 0));
</script>

<div class="pinned" data-pinned-page>
	{#if error}
		<div class="p-alert danger" role="alert"><div class="p-alert-title">Your pins could not be read</div><div>{error}</div></div>
	{:else if !loading && !count}
		<EmptyState title="Nothing is pinned" icon="pin">Pin an item, a doc, a run or a file from its ⋯ menu, or drop a link to one on the card below, and it stays in reach here and in the sidebar.</EmptyState>
	{/if}
	{#if !error}
		<div class="cards">
			{#each groups as group (group.id)}
				{#if group.id === "org" || group.rows.length}
					<PinsCard
						rows={group.rows}
						title={group.label}
						{onopen}
						onunpin={(row) => onunpin(group.id, row)}
						onmove={(id, to) => onmove(group.id, id, to)}
						ondrop={(text) => ondrop(group.id, text)}
					/>
				{/if}
			{/each}
		</div>
		<p class="p-c3 hint">Drag a row to reorder its card; drop a link from the address bar or a list on a card to pin it.</p>
	{/if}
</div>

<style>
	.pinned {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
		gap: var(--s4);
		align-items: start;
	}
	.hint {
		margin: 0;
	}
</style>
