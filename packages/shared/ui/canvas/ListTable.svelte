<script lang="ts" module>
	/** One column of a table's head. */
	export interface ListColumn {
		label: string;
		/** It sorts the rows: the direction it sorts in now, or null while another column does. Needs `onsort`. */
		sort?: "asc" | "desc" | null;
		/** At the right end (a time). */
		end?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * Every item of a kind in one table (Files, Projects): a head that selects them all and sorts them, the rows
	 * (`ListRow` with `columns`), straight or under groups (`ListTableGroup`), and a foot ("13 of 42 files", Show all).
	 * A phone leaves the head out: each row is its name and its last cell.
	 */
	import type { Snippet } from "svelte";
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Names the rows for a screen reader: "Files". */
		label: string;
		/** The grid columns after the checkbox, the same as each row's. */
		columns: string;
		heads: ListColumn[];
		/** Every row shown is selected (true), some are ("mixed"), or none. With `onselectall`, the head has a box. */
		checked?: boolean | "mixed";
		onselectall?: () => void;
		/** The rows have a box but the head selects nothing (groups do): the head keeps the box's column empty. */
		checkable?: boolean;
		/** A press on a sortable column: its index. */
		onsort?: (index: number) => void;
		/** The rows are under groups (`ListTableGroup`), each its own grid. */
		grouped?: boolean;
		children: Snippet;
		foot?: Snippet;
		class?: string;
		data?: Record<string, string | undefined>;
	}

	let { label, columns, heads, checked = false, onselectall, checkable = false, onsort, grouped = false, children, foot, class: klass = "", data = {} }: Props = $props();
</script>

<div class={cx("min-w-0 rounded-(--r-3) border border-line bg-(--panel)", klass)} data-list-table {...data}>
	<div class="grid min-h-9 items-center gap-3 rounded-t-(--r-3) bg-(--panel) pr-3 pl-6 text-(length:--text-sm)/(--lh) sm:pr-10 font-medium text-(--text-2) max-sm:hidden" style="grid-template-columns:{onselectall || checkable ? '24px ' : ''}{columns}" role="toolbar" aria-label={`Select and sort ${label.toLowerCase()}`}>
		{#if onselectall}<span class="-mx-1 flex"><Checkbox checked={checked === true} mixed={checked === "mixed"} label="Select all" onchange={() => onselectall()} /></span>{:else if checkable}<span></span>{/if}
		{#each heads as head (head.label)}
			<span class={cx("flex min-w-0", head.end && "justify-end")}>
				{#if head.sort !== undefined && onsort}
					<button type="button" class="-ml-1 inline-flex h-6 items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label={`Sort by ${head.label}${head.sort === "desc" ? ", newest first" : head.sort === "asc" ? ", oldest first" : ""}`} aria-pressed={head.sort !== null} onclick={() => onsort(heads.indexOf(head))} data-list-sort={head.label}>
						{head.label}{#if head.sort}<Icon name={head.sort === "desc" ? "chevron-down" : "chevron-up"} size={16} />{/if}
					</button>
				{:else}
					<span class="truncate">{head.label}</span>
				{/if}
			</span>
		{/each}
	</div>
	{#if grouped}
		{@render children()}
	{:else}
		<div role="grid" aria-multiselectable="true" aria-label={label}>{@render children()}</div>
	{/if}
	{#if foot}
		<div class="flex min-h-10 items-center justify-between gap-2 border-t border-line pr-3 pl-6 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:pl-3" data-list-foot>{@render foot()}</div>
	{/if}
</div>
