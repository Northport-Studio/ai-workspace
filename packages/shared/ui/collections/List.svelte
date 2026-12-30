<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { keyOf, type Selection, selectionKey, setListContext } from "./list-context.ts";
	import { moveByClick, scrollToId } from "./move.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onselectionchange"> {
		/** Rows can be selected: a listbox with arrow keys. Off: a plain list. */
		selectable?: boolean;
		/** Draw the solid selection as if the list had focus (a state sheet, or a list a pane keeps active). */
		focused?: boolean;
		/** A line under each row. */
		lined?: boolean;
		/** The list's accessible name. */
		label?: string;
		/** More than one row can be selected: Shift+arrows, Mod+A, Space (with `order`, `selection` and `onselectionchange`). */
		multi?: boolean;
		/** The rows' ids in the order shown. With `selection` and `onselectionchange` the keys run on the selection model (list-context.ts); without them, arrows click the next row. */
		order?: string[];
		selection?: Selection;
		onselectionchange?: (selection: Selection) => void;
		children: Snippet;
	}

	let { selectable = true, focused = false, lined = false, label, multi = false, order, selection, onselectionchange, class: cls, children, ...rest }: Props = $props();

	// ui-state: how many rows ask for the focused look (a Row with `focused`), so the list draws the solid selection.
	const ctx = $state({ forced: 0 });
	setListContext(ctx);

	function onkeydown(e: KeyboardEvent) {
		if (order && selection && onselectionchange) {
			const next = selectionKey(selection, keyOf(e), order, multi);
			if (!next) return;
			e.preventDefault();
			onselectionchange(next);
			scrollToId(e.currentTarget as HTMLElement, next.cursor);
			return;
		}
		moveByClick(e, e.currentTarget as HTMLElement, ".p-row");
	}
</script>

{#if selectable}
	<div
		{...rest}
		class={["p-list", cls, { lined, "is-focus": focused || ctx.forced > 0 }]}
		role="listbox"
		aria-label={label}
		aria-multiselectable={multi || undefined}
		tabindex="0"
		{onkeydown}
	>
		{@render children()}
	</div>
{:else}
	<div {...rest} class={["p-list", cls, { lined }]} role="list" aria-label={label}>
		{@render children()}
	</div>
{/if}
