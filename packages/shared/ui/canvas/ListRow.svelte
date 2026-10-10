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
		/** The block is pinned: a small pin shows unless the row has a trailing action. */
		pinned?: boolean;
		/** Selecting the row selects this id instead of its own (a prototype's screen selects the prototype). */
		selects?: string;
		/** Rows inside it, indented: a group's blocks, a prototype's screens. */
		children?: ListItem[];
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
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
		/** At the right end of the row: one small action ("Unpin"). */
		trailing?: Snippet<[item: ListItem]>;
	}

	let { item, depth = 0, selected = false, expanded, tabbable = false, compact = false, onselect, onopen, ontoggle, trailing }: Props = $props();
</script>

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
		"group/row relative flex min-w-0 cursor-default items-center gap-2 outline-offset-[-2px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus",
		compact ? "min-h-9 rounded-control px-2 max-sm:min-h-11" : "min-h-12 flex-wrap gap-y-0 px-3 py-1.5",
		selected ? (compact ? "bg-surface-active" : "bg-accent-subtle") : "hover:bg-surface-hover",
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
		<button type="button" tabindex="-1" aria-label={expanded ? `Fold ${item.title}` : `Unfold ${item.title}`} class="-ml-1 grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-active hover:text-fg max-sm:size-8" data-list-fold onclick={(event) => (event.stopPropagation(), ontoggle?.())}>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} />
		</button>
	{/if}
	{#if item.kind && !compact}
		<span class="flex-none rounded-control border border-line bg-surface px-2 py-0.5 text-small text-fg-muted" data-list-kind>{item.kind}</span>
	{:else if item.icon}
		<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />
	{/if}
	<span class={["truncate", compact ? "min-w-0 flex-1 text-small" : "min-w-[8ch] shrink text-body font-medium max-sm:flex-1", item.mono && "font-mono", compact && selected && "font-medium"]} title={item.title} data-list-title>{item.title}</span>
	{#if compact}
		{#if item.state}<span class="flex-none text-small text-fg-muted" data-list-state>{item.state.label}</span>{/if}
		{#if item.pinned}<Icon name="pin" size={14} class="flex-none text-fg-muted" label="Pinned" />{/if}
	{:else}
		{#if item.state}<span class="flex-none" data-list-state><Status label={item.state.label} tone={item.state.tone} /></span>{/if}
		<!-- On a phone the quieter texts drop to a line of their own under the title. -->
		<span class="flex min-w-0 flex-1 items-center justify-end gap-3 overflow-hidden text-small text-fg-muted max-sm:order-last max-sm:basis-full max-sm:justify-start max-sm:pb-1">
			{#if item.detail}<span class="min-w-0 shrink-[3] truncate" data-list-detail>{item.detail}</span>{/if}
			{#if item.meta}<span class="min-w-0 truncate" data-list-meta>{item.meta}</span>{/if}
		</span>
		{#if trailing}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span class="flex flex-none items-center" onclick={(event) => event.stopPropagation()} ondblclick={(event) => event.stopPropagation()} data-list-trailing>{@render trailing(item)}</span>
		{:else if item.pinned}
			<Icon name="pin" size={16} class="flex-none text-accent-text" label="Pinned" />
		{/if}
	{/if}
</div>
