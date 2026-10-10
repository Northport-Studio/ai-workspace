<script lang="ts" module>
	import type { ListItem } from "./ListRow.svelte";

	/** One section of a list of blocks, as data. */
	export interface ListGroup {
		id: string;
		label: string;
		count?: string | number;
		items: ListItem[];
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import ListRow from "./ListRow.svelte";
	import ListSection from "./ListSection.svelte";

	interface Props {
		/** What the list is of, for assistive technology: "Blocks on this tab". */
		label: string;
		sections: ListGroup[];
		/** The selected ids (what a row `selects`, its own id by default): the same selection as on the canvas. */
		selected: ReadonlySet<string>;
		/** Ids of sections and of rows that are folded. */
		folded: ReadonlySet<string>;
		/** The selection the person asked for. */
		onselect: (ids: string[]) => void;
		onfold: (id: string, folded: boolean) => void;
		/** A double click or Enter on a row: open that block. */
		onopen?: (id: string) => void;
		/** One small action at the right end of each row. */
		trailing?: Snippet<[item: ListItem]>;
		/** One action at the right end of a section's heading. */
		sectionAction?: Snippet<[section: ListGroup]>;
	}

	let { label, sections, selected, folded, onselect, onfold, onopen, trailing, sectionAction }: Props = $props();

	let root = $state<HTMLElement>();
	/** Where a Shift-click or Shift-arrow range starts: the row last picked without Shift. */
	let anchor: string | null = null;

	const target = (item: ListItem) => item.selects ?? item.id;

	/** The rows on screen, in order. */
	const shown = $derived.by(() => {
		const out: ListItem[] = [];
		const walk = (items: ListItem[]) => {
			for (const item of items) {
				out.push(item);
				if (item.children?.length && !folded.has(item.id)) walk(item.children);
			}
		};
		for (const section of sections) if (!folded.has(section.id)) walk(section.items);
		return out;
	});
	/** The row Tab lands on: the first selected one on screen, or the first. */
	const tabbable = $derived((shown.find((item) => selected.has(target(item))) ?? shown[0])?.id);

	const unique = (ids: string[]) => [...new Set(ids)];

	function range(from: string, to: string): string[] {
		const a = shown.findIndex((item) => item.id === from);
		const b = shown.findIndex((item) => item.id === to);
		if (a < 0 || b < 0) return [];
		return unique(shown.slice(Math.min(a, b), Math.max(a, b) + 1).map(target));
	}

	/** A click picks the row alone; with ⌘/Ctrl it is added to or taken from the selection; with Shift the rows from the last pick to it. */
	function pick(item: ListItem, event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) {
		const id = target(item);
		if (event.shiftKey && anchor) return onselect(range(anchor, item.id));
		anchor = item.id;
		if (event.metaKey || event.ctrlKey) return onselect(selected.has(id) ? [...selected].filter((other) => other !== id) : [...selected, id]);
		onselect([id]);
	}

	const rowEl = (id: string) => root?.querySelector<HTMLElement>(`[data-list-row="${CSS.escape(id)}"]`);

	function keydown(event: KeyboardEvent) {
		const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-list-row]");
		// Keys typed in a control inside a row (its action button) are that control's.
		if (!el || event.target !== el) return;
		const at = shown.findIndex((item) => item.id === el.dataset.listRow);
		const item = shown[at];
		if (!item) return;
		const go = (to: number) => {
			const next = shown[Math.max(0, Math.min(shown.length - 1, to))];
			if (!next) return;
			event.preventDefault();
			rowEl(next.id)?.focus();
			// Shift and an arrow grow the selection to the row moved to.
			if (event.shiftKey) {
				anchor ??= item.id;
				onselect(range(anchor, next.id));
			}
		};
		if (event.key === "ArrowDown") return go(at + 1);
		if (event.key === "ArrowUp") return go(at - 1);
		if (event.key === "Home") return go(0);
		if (event.key === "End") return go(shown.length - 1);
		if (event.key === "ArrowRight" && item.children?.length && folded.has(item.id)) return (event.preventDefault(), onfold(item.id, false));
		if (event.key === "ArrowLeft" && item.children?.length && !folded.has(item.id)) return (event.preventDefault(), onfold(item.id, true));
		if (event.key === " ") {
			event.preventDefault();
			return pick(item, { metaKey: event.metaKey, ctrlKey: true, shiftKey: event.shiftKey });
		}
		if (event.key === "Enter") {
			event.preventDefault();
			if (onopen && selected.has(target(item)) && selected.size === 1) return onopen(target(item));
			return pick(item, event);
		}
		if (event.key === "a" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			return onselect(unique(shown.map(target)));
		}
		if (event.key === "Escape" && selected.size > 0) {
			event.preventDefault();
			onselect([]);
		}
	}
</script>

{#snippet rows(items: ListItem[], depth: number)}
	{#each items as item (item.id)}
		{@const open = item.children?.length ? !folded.has(item.id) : undefined}
		<ListRow {item} {depth} selected={selected.has(target(item))} expanded={open} tabbable={item.id === tabbable} onselect={(event) => pick(item, event)} onopen={onopen ? () => onopen(target(item)) : undefined} ontoggle={() => onfold(item.id, !folded.has(item.id))} {trailing} />
		{#if open && item.children}{@render rows(item.children, depth + 1)}{/if}
	{/each}
{/snippet}

<!-- The blocks of a tab (or every pinned block) as a list: the same selection as the canvas, by click, ⌘/Ctrl, Shift and the arrow keys. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div bind:this={root} role="tree" tabindex="-1" aria-label={label} aria-multiselectable="true" class="flex min-w-0 flex-col gap-4" data-board-list onkeydown={keydown}>
	{#each sections as section (section.id)}
		{#snippet action()}{@render sectionAction?.(section)}{/snippet}
		<ListSection label={section.label} count={section.count} open={!folded.has(section.id)} ontoggle={() => onfold(section.id, !folded.has(section.id))} action={sectionAction ? action : undefined} data={{ "data-list-section": section.id }}>
			{@render rows(section.items, 0)}
		</ListSection>
	{/each}
</div>
