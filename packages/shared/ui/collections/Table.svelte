<script lang="ts" module>
	export interface TableColumn {
		key: string;
		label: string;
		/** A CSS width for the column (`120px`, `30%`); the rest share what is left. */
		width?: string;
		/** `end` right-aligns it with tabular figures (numbers, sizes). */
		align?: "start" | "end";
		sortable?: boolean;
	}

	export interface TableSort {
		key: string;
		dir: "asc" | "desc";
	}
</script>

<script lang="ts" generics="T extends { id: string }">
	import type { Snippet } from "svelte";
	import type { HTMLTableAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import { keyOf, type Selection, selectionClick, selectionKey } from "./list-context.ts";
	import { moveByClick, scrollToId } from "./move.ts";

	interface Props extends Omit<HTMLTableAttributes, "onselect" | "onselectionchange" | "children"> {
		columns: TableColumn[];
		rows: T[];
		/** The selected rows' ids (when the selection model is not used). */
		selected?: string[];
		sort?: TableSort;
		/** The table's accessible name. */
		label?: string;
		/** Draw the solid selection as if the table had focus. */
		focused?: boolean;
		zebra?: boolean;
		lined?: boolean;
		/** More than one row can be selected: Shift+arrows, Mod+A, Space, Shift and Mod clicks (with `selection` and `onselectionchange`). */
		multi?: boolean;
		/** A checkbox column (with `selection` and `onselectionchange`); the head's box selects all. */
		checkable?: boolean;
		selection?: Selection;
		onselectionchange?: (selection: Selection) => void;
		onsort?: (key: string) => void;
		onselect?: (id: string, event: MouseEvent) => void;
		/** A cell's content; else the row's value for the column, as text. */
		cell?: Snippet<[T, TableColumn]>;
	}

	let { columns, rows, selected = [], sort, label, focused = false, zebra = false, lined = false, multi = false, checkable = false, selection, onselectionchange, onsort, onselect, cell, class: cls, ...rest }: Props = $props();

	const order = $derived(rows.map((r) => r.id));
	const model = $derived(selection && onselectionchange ? selection : null);
	const chosen = $derived(new Set(model ? model.ids : selected));
	const all = $derived(rows.length > 0 && rows.every((r) => chosen.has(r.id)));
	const some = $derived(!all && rows.some((r) => chosen.has(r.id)));

	const ariaSort = (c: TableColumn) => (sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined);

	function onkeydown(e: KeyboardEvent) {
		if (model && onselectionchange) {
			const next = selectionKey(model, keyOf(e), order, multi || checkable);
			if (!next) return;
			e.preventDefault();
			onselectionchange(next);
			scrollToId(e.currentTarget as HTMLElement, next.cursor);
			return;
		}
		moveByClick(e, e.currentTarget as HTMLElement, "tbody tr");
	}

	function pick(id: string, e: MouseEvent) {
		if (model && onselectionchange) onselectionchange(selectionClick(model, id, { shift: e.shiftKey, mod: e.metaKey || e.ctrlKey }, order, multi || checkable));
		onselect?.(id, e);
	}

	function check(id: string, on: boolean) {
		if (!model || !onselectionchange) return;
		const ids = on ? order.filter((x) => x === id || model.ids.includes(x)) : model.ids.filter((x) => x !== id);
		onselectionchange({ ids, anchor: id, cursor: id });
	}
</script>

<table
	{...rest}
	class={["p-table", { zebra, lined, "is-focus": focused }, cls]}
	role="grid"
	tabindex="0"
	aria-label={label}
	aria-multiselectable={multi || checkable || undefined}
	{onkeydown}
>
	<colgroup>
		{#if checkable}<col style:width="34px" />{/if}
		{#each columns as c (c.key)}<col style:width={c.width} />{/each}
	</colgroup>
	<thead>
		<tr>
			{#if checkable}
				<th class="chk">
					<label class="p-check">
						<input
							type="checkbox"
							checked={all}
							indeterminate={some}
							aria-label="Select all"
							onchange={(e) => onselectionchange?.(e.currentTarget.checked ? { ids: [...order], anchor: order[0] ?? null, cursor: model?.cursor ?? null } : { ids: [], anchor: null, cursor: model?.cursor ?? null })}
						/><span class="p-box"></span>
					</label>
				</th>
			{/if}
			{#each columns as c (c.key)}
				<th
					class={{ r: c.align === "end" }}
					data-sort={c.sortable ? c.key : undefined}
					aria-sort={ariaSort(c)}
					tabindex={c.sortable ? -1 : undefined}
					onclick={c.sortable ? () => onsort?.(c.key) : undefined}
					onkeydown={c.sortable ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onsort?.(c.key)) : undefined}
				>
					{c.label}{#if c.sortable}<Icon name="arrow-up" class="p-i p-sort" />{/if}
				</th>
			{/each}
		</tr>
	</thead>
	<tbody>
		{#each rows as row (row.id)}
			<tr
				class={{ "is-selected": chosen.has(row.id), "is-cursor": !!model && model.cursor === row.id && (multi || checkable) }}
				aria-selected={chosen.has(row.id)}
				data-id={row.id}
				onclick={(e) => pick(row.id, e)}
			>
				{#if checkable}
					<td class="chk">
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
						<label class="p-check" onclick={(e) => e.stopPropagation()}>
							<input type="checkbox" checked={chosen.has(row.id)} aria-label="Select row" onchange={(e) => check(row.id, e.currentTarget.checked)} /><span class="p-box"></span>
						</label>
					</td>
				{/if}
				{#each columns as c (c.key)}
					<td class={{ r: c.align === "end" }}>
						{#if cell}{@render cell(row, c)}{:else}{String((row as Record<string, unknown>)[c.key] ?? "")}{/if}
					</td>
				{/each}
			</tr>
		{/each}
	</tbody>
</table>
