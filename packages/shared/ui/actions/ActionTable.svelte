<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";
	/** A cell: plain words, mono words (a path, a name), or chips with a tone ("Cached on hel-1"). */
	export type ActionTableCell = string | { text: string; mono?: boolean } | { chips: { label: string; tone: StatusTone }[] };
	export interface ActionTableRow {
		id: string;
		cells: ActionTableCell[];
	}
</script>

<script lang="ts">
	/*
	 * The plain tables of the Actions pages: the toolbox, the files/ folders, a tool's parameters. Columns line up on a
	 * wide page; on a narrow one every row is a card whose cells say their column's name, so nothing scrolls sideways.
	 * `onremove` adds a remove button at the end of each row.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";

	interface Props {
		label: string;
		/** Column names, with their share of the width (1 when left out). */
		columns: { label: string; grow?: number }[];
		rows: ActionTableRow[];
		empty?: string;
		onremove?: (id: string) => void;
		removeLabel?: string;
	}

	let { label, columns, rows, empty = "Nothing yet", onremove, removeLabel = "Remove" }: Props = $props();

	const template = $derived([...columns.map((c) => `minmax(0,${c.grow ?? 1}fr)`), ...(onremove ? ["2rem"] : [])].join(" "));
</script>

<div class="@container flex min-w-0 flex-col overflow-hidden p-card" role="table" aria-label={label} data-action-table={label}>
	<div class="grid gap-x-3 border-b border-line px-4 py-2.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) @max-[640px]:hidden" style:grid-template-columns={template} role="row">
		{#each columns as column (column.label)}<span role="columnheader">{column.label}</span>{/each}
		{#if onremove}<span></span>{/if}
	</div>
	{#each rows as row (row.id)}
		<div class="relative grid min-w-0 items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3 last:border-b-0 @max-[640px]:!grid-cols-1 @max-[640px]:pr-12" style:grid-template-columns={template} role="row" data-action-table-row={row.id}>
			{#each row.cells as cell, i (i)}
				<span class="min-w-0 text-(length:--text-sm)/(--lh)" role="cell">
					<span class="text-(--text-2) @min-[641px]:hidden">{columns[i]?.label}: </span>
					{#if typeof cell === "string"}<span class={i === 0 ? "font-semibold text-fg" : "text-(--text-2)"}>{cell}</span>
					{:else if "chips" in cell}<span class="inline-flex flex-wrap gap-1">{#each cell.chips as chip (chip.label)}<Status label={chip.label} tone={chip.tone} />{/each}</span>
					{:else}<span class={["break-all font-mono", i === 0 ? "font-semibold text-fg" : "text-fg"]}>{cell.text}</span>{/if}
				</span>
			{/each}
			{#if onremove}
				<span class="@max-[640px]:absolute @max-[640px]:right-2 @max-[640px]:top-2" role="cell"><IconButton label={`${removeLabel} ${typeof row.cells[0] === "string" ? row.cells[0] : row.id}`} variant="bare" size={28} onclick={() => onremove(row.id)}><Icon name="trash-2" size={14} /></IconButton></span>
			{/if}
		</div>
	{:else}
		<p class="m-0 px-4 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{empty}</p>
	{/each}
</div>
