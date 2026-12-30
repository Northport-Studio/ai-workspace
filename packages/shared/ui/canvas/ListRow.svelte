<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	/** One row of a list of blocks, as data: what `BoardList` draws a `ListRow` from. */
	export interface ListItem {
		/** Unique in the list. */
		id: string;
		title: string;
		/** What it is, as a picture (a repository, a group) … */
		icon?: IconName;
		/** … or as a word in a small tag ("Note", "File", "Link"). One of the two is enough. */
		kind?: string;
		/** The title is a path, a repository or an address: set in the monospace face. */
		mono?: boolean;
		/** A second, quieter text after the title: the start of a note, a link's host. */
		detail?: string;
		/** Who, when and where, at the right: "On Dev, Hannah, 2 days ago". */
		meta?: string;
		/** A state word with its tone: "Draft", "Failing", "Working". */
		state?: { label: string; tone: StatusTone };
		/** Selecting the row selects this id instead of its own (a prototype's screen selects the prototype). */
		selects?: string;
		/** Rows inside it, indented: a group's blocks, a prototype's screens. */
		children?: ListItem[];
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { contextMenuAt, type MenuPoint } from "../controls/context-menu.ts";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		item: ListItem;
		/** 0 for a row of a section, 1 for a row inside it. */
		depth?: number;
		selected?: boolean;
		/** With children: whether they are shown. Undefined for a row without any. */
		expanded?: boolean;
		/** The one row of the list that takes Tab; the arrows move between rows. */
		tabbable?: boolean;
		/** Dense: 36px rows without the tag, the meta or the detail (the sidebar's "On this tab"). */
		compact?: boolean;
		onselect?: (event: MouseEvent) => void;
		/** A double click: open the block. */
		onopen?: () => void;
		ontoggle?: () => void;
		/** At the right end of the row: one small action ("Remove"). */
		trailing?: Snippet<[item: ListItem]>;
		/**
		 * A row of a table (`ListTable`): the grid columns after the checkbox, the same as the table's head
		 * ("minmax(0,1fr) 140px 150px 112px"): the name, then `cells`, then `end`. The row is an option of its listbox.
		 */
		columns?: string;
		/** Table: a box leads the row and ticks it (`selected`). With Shift held the caller selects a range. */
		oncheck?: (event: MouseEvent | KeyboardEvent) => void;
		/** Table: the row can be dragged (into a chat, a composer, a project); a grip shows on hover. */
		ondragstart?: (event: DragEvent) => void;
		/** Table: the name is a link to the item's page. */
		href?: string;
		/** Table: the cells between the name and `end`. A phone leaves them out. */
		cells?: Snippet<[item: ListItem]>;
		/** Table: the last cell, at the right ("2 min ago"); a phone keeps it. */
		end?: string;
		/** Table: the name cell in place of the icon and title (an open button, the field a rename types in). */
		name?: Snippet<[item: ListItem]>;
		/** Table: a line under the name on a phone, in place of the cells ("Asks a question"). */
		sub?: Snippet<[item: ListItem]>;
		/** Table: the row's ⋯ menu (a right-click opens it too, at the pointer). */
		onmenu?: (anchor: HTMLElement, point?: MenuPoint) => void;
		/** Table: the ⋯ menu is open. */
		menuOpen?: boolean;
		/** Table: something dragged over the row that it takes (`ondragover` prevents the default), and dropped on it. `dropping` draws the dashed drop edge. */
		ondragover?: (event: DragEvent) => void;
		ondragleave?: (event: DragEvent) => void;
		ondrop?: (event: DragEvent) => void;
		dropping?: boolean;
		/** Table: set on the row, for tests and callers that look it up. */
		data?: Record<string, string | undefined>;
	}

	let { item, depth = 0, selected = false, expanded, tabbable = false, compact = false, onselect, onopen, ontoggle, trailing, columns, oncheck, ondragstart, href, cells, end, name, sub, onmenu, menuOpen = false, ondragover, ondragleave, ondrop, dropping = false, data = {} }: Props = $props();

	let rowEl = $state<HTMLElement | null>(null);

	/** Table keys: Enter opens, Space or X ticks, the arrows move to the row above or below (across groups). */
	function tableKey(event: KeyboardEvent) {
		if (event.target !== event.currentTarget) return;
		if (event.key === "Enter") {
			event.preventDefault();
			onopen?.();
		} else if ((event.key === " " || event.key === "x") && oncheck) {
			event.preventDefault();
			oncheck(event);
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			const rows = [...(rowEl?.closest("[data-list-table]")?.querySelectorAll<HTMLElement>("[data-list-table-row]") ?? [])];
			const next = rows[rows.indexOf(rowEl!) + (event.key === "ArrowDown" ? 1 : -1)];
			if (!next) return;
			event.preventDefault();
			next.focus();
		}
	}

	function tableMenu(event: MouseEvent) {
		if (!onmenu || !rowEl) return;
		const at = contextMenuAt(event);
		if (at) onmenu(rowEl, at.point);
	}
</script>

{#if columns}
	<!-- A table row (a row of a grid, its name, cells and end each a cell, so the name's link and the ⋯ can sit in it): the box and the grip are for the pointer; the row itself takes the keys (Enter, Space or X, the arrows). -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		bind:this={rowEl}
		role="row"
		aria-selected={selected}
		tabindex={tabbable ? 0 : -1}
		draggable={ondragstart ? true : undefined}
		class={[
			"group/row relative grid min-h-10 min-w-0 cursor-default items-center gap-3 border-t border-line pr-3 pl-6 text-(length:--text-sm)/(--lh) sm:pr-10 transition-colors outline-offset-[-2px] focus-visible:focus-ring",
			oncheck ? "max-sm:grid-cols-[24px_minmax(0,1fr)_auto]!" : "max-sm:grid-cols-[minmax(0,1fr)_auto]!",
			"max-sm:min-h-14 max-sm:py-2 max-sm:pl-3",
			selected ? "bg-(--accent-soft)" : "hover:bg-(--hover)",
			dropping && "outline outline-2 -outline-offset-2 outline-dashed outline-accent",
		]}
		style="grid-template-columns:{oncheck ? '24px ' : ''}{columns}"
		data-list-table-row={item.id}
		data-selected={selected ? "true" : undefined}
		{...data}
		onclick={(event) => onselect?.(event)}
		ondblclick={(event) => !(event.target as Element).closest("a, button, input") && onopen?.()}
		onkeydown={tableKey}
		oncontextmenu={tableMenu}
		{ondragstart}
		{ondragover}
		{ondragleave}
		{ondrop}
	>
		{#if ondragstart}
			<span class="pointer-events-none absolute top-1/2 left-1 flex -translate-y-1/2 text-(--text-2) opacity-0 group-hover/row:opacity-100 max-sm:hidden" aria-hidden="true" data-list-grip><Icon name="grip-vertical" size={16} /></span>
		{/if}
		{#if oncheck}
			<!-- The row is the option and carries the state; the box is its picture, pressed with the pointer. -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span class="group/check -mx-1 grid size-6 cursor-pointer place-items-center rounded-(--r-2)" aria-hidden="true" data-list-check onclick={(event) => (event.stopPropagation(), oncheck(event))}>
				<span class={["box-border grid size-4 place-items-center rounded-check border-[1.5px] transition-colors", selected ? "border-accent-text bg-accent-text text-bg" : "border-(--text-2) bg-(--panel) group-hover/check:border-fg"]}>
					{#if selected}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M20 6 9 17l-5-5" /></svg>{/if}
				</span>
			</span>
		{/if}
		<span role="gridcell" class="flex min-w-0 flex-col">
			{#if name}
				{@render name(item)}
			{:else}
				<svelte:element this={href ? "a" : "span"} {href} class="flex min-h-8 min-w-0 items-center gap-2 text-(length:--text-md)/(--lh) font-medium text-fg no-underline" data-list-title>
					{#if item.icon}<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />{/if}
					<span class={["min-w-0 truncate max-sm:whitespace-normal", item.mono && "font-mono"]} title={item.title}>{item.title}</span>
				</svelte:element>
			{/if}
			{#if sub}<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2) sm:hidden">{@render sub(item)}</span>{/if}
		</span>
		{#if cells}<span role="gridcell" class="contents max-sm:hidden">{@render cells(item)}</span>{/if}
		<span role="gridcell" class={["flex min-w-0 items-center justify-end gap-1 text-right text-(--text-2)", sub && "max-sm:self-start max-sm:pt-1.5"]}>
			{#if end}<span class="truncate" data-list-end>{end}</span>{/if}
			{#if onmenu}
				<!-- At the right edge, in the gutter every row and the head keep for it, while the row is hovered or focused (a phone keeps it beside the cell). -->
				<button type="button" class={["grid size-6 flex-none place-items-center rounded-(--r-2) border-none text-(--text-2) hover:bg-(--press) hover:text-fg sm:absolute sm:top-1/2 sm:right-2 sm:-translate-y-1/2 max-sm:-my-1 max-sm:-mr-1", selected ? "sm:bg-(--accent-soft)" : "sm:bg-(--hover)", !menuOpen && "sm:opacity-0 sm:group-focus-within/row:opacity-100 sm:group-hover/row:opacity-100"]} aria-label={`Actions for ${item.title}`} aria-haspopup="menu" aria-expanded={menuOpen} data-tip={`Actions for ${item.title}`} data-list-menu onclick={(event) => (event.stopPropagation(), onmenu(event.currentTarget))}>
					<Icon name="ellipsis" size={16} />
				</button>
			{/if}
		</span>
	</div>
{:else}

<!-- A treeitem: the list (`BoardList`) owns the keys. The fold button and the trailing action are for the pointer and keep out of the tab order of the rows. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
	role="treeitem"
	aria-level={depth + 1}
	aria-selected={selected}
	aria-expanded={expanded}
	tabindex={tabbable ? 0 : -1}
	class={[
		// A row the arrow keys moved to is not in the tab order (`tabindex="-1"`), so it draws its own ring.
		"group/row relative flex min-w-0 cursor-default items-center gap-2 outline-offset-[-2px] focus-visible:focus-ring",
		compact ? "min-h-9 rounded-(--r-2) px-2 max-sm:min-h-11" : "min-h-12 flex-wrap gap-y-0 px-3 py-1.5",
		selected ? (compact ? "bg-(--press)" : "bg-(--accent-soft)") : "hover:bg-(--hover)",
	]}
	style="padding-left:{(compact ? 8 : 12) + depth * (compact ? 16 : 32)}px"
	data-list-row={item.id}
	data-selects={item.selects ?? item.id}
	data-depth={depth}
	data-selected={selected ? "" : undefined}
	onclick={(event) => onselect?.(event)}
	ondblclick={() => onopen?.()}
>
	{#if expanded !== undefined}
		<button type="button" tabindex="-1" aria-label={expanded ? `Fold ${item.title}` : `Unfold ${item.title}`} class="-ml-1 grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--press) hover:text-fg max-sm:size-8" data-list-fold onclick={(event) => (event.stopPropagation(), ontoggle?.())}>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} />
		</button>
	{/if}
	{#if item.kind && !compact}
		<span class="flex-none rounded-(--r-2) border border-line bg-(--panel) px-2 py-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-list-kind>{item.kind}</span>
	{:else if item.icon}
		<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />
	{/if}
	<span class={["truncate", compact ? "min-w-0 flex-1 text-(length:--text-sm)/(--lh)" : "min-w-[8ch] shrink text-(length:--text-md)/(--lh) font-medium max-sm:flex-1", item.mono && "font-mono", compact && selected && "font-medium"]} title={item.title} data-list-title>{item.title}</span>
	{#if compact}
		{#if item.state}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-list-state>{item.state.label}</span>{/if}
	{:else}
		{#if item.state}<span class="flex-none" data-list-state><Status label={item.state.label} tone={item.state.tone} /></span>{/if}
		<!-- On a phone the quieter texts drop to a line of their own under the title. -->
		<span class="flex min-w-0 flex-1 items-center justify-end gap-3 overflow-hidden text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:order-last max-sm:basis-full max-sm:justify-start max-sm:pb-1">
			{#if item.detail}<span class="min-w-0 shrink-[3] truncate" data-list-detail>{item.detail}</span>{/if}
			{#if item.meta}<span class="min-w-0 truncate" data-list-meta>{item.meta}</span>{/if}
		</span>
		{#if trailing}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span class="flex flex-none items-center" onclick={(event) => event.stopPropagation()} ondblclick={(event) => event.stopPropagation()} data-list-trailing>{@render trailing(item)}</span>
		{/if}
	{/if}
</div>
{/if}
