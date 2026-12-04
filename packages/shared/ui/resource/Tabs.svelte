<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	export interface TabsItem {
		value: string;
		/** Else the ref's label. */
		label?: string;
		/** Else the ref kind's icon. */
		icon?: IconName;
		/** What the tab shows: it then drags as that thing, and is named and marked by its kind. */
		ref?: EntityRef;
		/** A count after the label: 3, "4 of 9". */
		count?: number | string;
		/** Line changes after the label, `+120 −34` in green and red (read as "120 lines added, 34 removed"). */
		diff?: { additions: number; deletions: number };
		/** A status chip after the label: "Live", "Failed"; `title` is its tooltip. */
		status?: { label: string; tone: StatusTone; title?: string };
		/** The tooltip. */
		title?: string;
		/** Icon only, the label in the tooltip (a phone's toolbar). */
		iconOnly?: boolean;
		/** Shows a dot on its close button until the pointer is on it: unsaved changes. */
		dirty?: boolean;
		/** Something new in it the person has not seen (a conversation's messages): a dot after the label. */
		unread?: boolean;
		/** On the tab's button. */
		data?: Record<string, string | boolean | undefined>;
		/** On its close button. A tab list holds only tabs: the close and unpin buttons are for the pointer, out of the tab order and hidden from assistive tech; the keyboard closes with Delete (the tab says so in `aria-keyshortcuts`) and pins from the tab menu. */
		closeData?: Record<string, string | boolean | undefined>;
		/** Instead of a kind's drag: what a tab carries that is not a resource yet. */
		ondrag?: (event: DragEvent) => void;
		/** Shows a close button; `onclose` is what it calls. */
		closable?: boolean;
		/** Pinned: a pin in place of the close button (pressing it unpins, through `onpin`). Leave `closable` off. */
		pinned?: boolean;
		/** Makes the tab a link (a page's own tabs). */
		href?: string;
		disabled?: boolean;
		/** Only passed through, and the next one takes its spot: the label leans. */
		preview?: boolean;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: "hover" | "pressed" | "focus";
	}
	/** `strip` the open tabs above the work, `pill` a page's views, `underline` a dialog's or panel's sections, `rail` a vertical list of them, `chat` a panel's conversations, `file` open files above an editor. */
	export type TabsVariant = "strip" | "pill" | "underline" | "rail" | "chat" | "file";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { rovingIndex, focusTab } from "../controls/roving.ts";
	import { portal } from "../anchor.ts";
	import { floating } from "../controls/floating.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import DragIcon from "./DragIcon.svelte";
	import Status from "../Status.svelte";
	import { shortCount } from "./short-count.ts";
	import { activateOnKey, resourceView, startResourceDrag, resourceItem } from "./view.ts";

	interface Props {
		items: TabsItem[];
		value: string;
		variant?: TabsVariant;
		/** The list's name. */
		label?: string;
		onchange?: (value: string) => void;
		onclose?: (value: string) => void;
		/** Shows a + after the tabs (`strip`). */
		onadd?: () => void;
		/** Dragging one tab onto another (`strip`) puts it there. */
		onmove?: (from: string, to: string) => void;
		/** A pinned tab's pin was pressed: unpin it. */
		onpin?: (value: string, pinned: boolean) => void;
		/** A tab was right-clicked: its menu (Pin, Close, Close others). */
		onmenu?: (value: string, event: MouseEvent) => void;
		/** `rail`: a column beside a wide dialog, a row above a narrow one; `auto` is a row below 640px and a column above. Unset, the plain list. */
		layout?: "auto" | "rail" | "strip";
		/** Each tab's id is `<idPrefix>-tab-<value>`, for its panel's `aria-labelledby`. */
		idPrefix?: string;
		/** `underline`: which side of the tabs the content is on. `bottom` puts the line and the marker on the tabs' top edge, for tabs under their content (a popover that opens upwards). */
		edge?: "top" | "bottom";
		/** Before a tab's label, instead of its icon: an avatar. */
		lead?: Snippet<[TabsItem]>;
		/** After a tab's label: a badge, a status. */
		end?: Snippet<[TabsItem]>;
		/** On resting on a tab, a card about it instead of a tooltip. */
		card?: Snippet<[TabsItem]>;
		/** Before and after the list, in the same bar: "+", history, collapse. */
		before?: Snippet;
		after?: Snippet;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { items, value, variant = "pill", label, onchange, onclose, onadd, onmove, onpin, onmenu, layout, idPrefix, edge = "top", lead, end, card, before, after, class: klass = "", ...rest }: Props = $props();

	/** The tab the pointer rests on, and where its card hangs from. */
	let resting = $state.raw<{ item: TabsItem; anchor: HTMLElement } | null>(null);
	let restTimer: ReturnType<typeof setTimeout> | undefined;
	function restOn(item: TabsItem, anchor: HTMLElement) {
		if (!card) return;
		clearTimeout(restTimer);
		restTimer = setTimeout(() => (resting = { item, anchor }), resting ? 0 : 350);
	}
	function leave() {
		clearTimeout(restTimer);
		resting = null;
	}
	$effect(() => leave);
	// A closed tab takes its card with it.
	$effect(() => {
		if (resting && !items.some((item) => item.value === resting!.item.value)) resting = null;
	});

	/** The tab being dragged within the strip; another drag (a row, a file) leaves the order alone. */
	let moving = $state<string | null>(null);

	const shown = $derived(
		items.map((item) => {
			const view = item.ref ? resourceView(item.ref, item.label) : null;
			return { ...item, view, label: view?.label ?? item.label ?? item.value, icon: item.icon ?? view?.icon, draggable: view?.draggable ?? false };
		}),
	);

	let list = $state<HTMLElement>();
	// The open tabs can be more than fit: the one on screen is scrolled into view.
	$effect(() => {
		void value;
		void shown.length;
		if (variant === "pill" || variant === "underline") return;
		// On the next frame: a tab just opened has its place then.
		const frame = requestAnimationFrame(() => list?.querySelector<HTMLElement>("[data-tab-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
		return () => cancelAnimationFrame(frame);
	});

	function pick(item: TabsItem) {
		if (!item.disabled && item.value !== value) onchange?.(item.value);
	}

	function keydown(event: KeyboardEvent, index: number) {
		if ((event.key === "Delete" || event.key === "Backspace") && items[index]!.closable && onclose) {
			event.preventDefault();
			onclose(items[index]!.value);
			return;
		}
		const next = rovingIndex(event, index, items.length);
		if (next >= 0) {
			event.preventDefault();
			focusTab(event.currentTarget as HTMLElement, next);
			pick(items[next]!);
			return;
		}
		activateOnKey(event, () => pick(items[index]!));
	}

	const LIST: Record<TabsVariant, string> = {
		strip: "h-10 items-stretch overflow-x-auto border-b border-line bg-bg-subtle pl-1 max-sm:h-11",
		pill: "flex-wrap items-center gap-1",
		underline: "items-stretch gap-1 overflow-x-auto border-b border-line",
		rail: "flex-col gap-0.5",
		chat: "items-center gap-[4px] overflow-x-auto [scrollbar-width:none]",
		file: "overflow-x-auto border-b border-line bg-surface [scrollbar-width:thin]",
	};
	const TAB: Record<TabsVariant, string> = {
		strip: "w-[176px] border-r border-line pl-2.5 pr-1 max-sm:w-[148px]",
		pill: "h-8 rounded-control px-2.5",
		/* A pane's tabs: rounded tops, a hover fill, the padding on the tab itself so its focus ring is a rounded box. */
		underline: "-mb-px h-9 rounded-t-control border-b-2",
		rail: "h-8 w-full rounded-control px-2.5",
		chat: "max-w-[180px] min-h-7 rounded-control border pl-1 pr-0.5",
		file: "border-r border-line py-[6px] pl-3 pr-1 font-mono font-normal",
	};
	const ON: Record<TabsVariant, string> = {
		strip: "bg-bg font-semibold text-fg",
		pill: "bg-surface-active text-fg",
		underline: "border-accent-text text-fg",
		rail: "bg-surface-active text-fg",
		chat: "border-line-strong bg-surface-active font-medium text-fg",
		file: "bg-surface text-fg",
	};
	/* A rail in a settings dialog: the column marks the current tab with a lichen fill, the row with a 2px olive underline (never lichen on white). */
	const LAYOUT_LIST = {
		rail: "w-[184px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface p-2",
		strip: "flex-none flex-row gap-1 overflow-x-auto border-b border-line bg-surface px-2",
		auto: "flex-none bg-surface max-sm:flex-row max-sm:gap-1 max-sm:overflow-x-auto max-sm:border-b max-sm:px-2 sm:w-[184px] sm:flex-col sm:gap-0.5 sm:overflow-y-auto sm:border-r sm:p-2 border-line",
	};
	const LAYOUT_TAB = {
		rail: { base: "min-h-9 w-full rounded-control px-2.5 py-1.5", on: "bg-accent font-semibold text-accent-contrast", off: "text-fg-muted hover:bg-surface-hover hover:text-fg" },
		strip: { base: "-mb-px h-10 flex-none border-b-2 px-2.5", on: "border-accent-text font-semibold text-fg", off: "border-transparent text-fg-muted hover:text-fg" },
		auto: { base: "max-sm:-mb-px max-sm:h-10 max-sm:flex-none max-sm:border-b-2 max-sm:px-2.5 sm:min-h-9 sm:w-full sm:rounded-control sm:px-2.5 sm:py-1.5", on: "font-semibold max-sm:border-accent-text max-sm:text-fg sm:bg-accent sm:text-accent-contrast", off: "text-fg-muted hover:text-fg max-sm:border-transparent sm:hover:bg-surface-hover" },
	};
	const COUNT_ON = { rail: "text-accent-contrast", strip: "text-fg-muted", auto: "text-fg-muted sm:text-accent-contrast" };
	/** Underline tabs under their content: the line and the marker on the top edge. */
	const UNDER_BOTTOM = { list: "items-stretch gap-4 overflow-x-auto border-t border-line", tab: "-mt-px h-9 border-t-2" };
	const under = $derived(!layout && variant === "underline" && edge === "bottom");
	/** `aria-controls` only names the panel once it is on the page. */
	let hasPanel = $state(false);
	$effect(() => {
		void value;
		hasPanel = !!idPrefix && !!document.getElementById(`${idPrefix}-panel`);
	});
</script>

{#snippet bar()}
<!-- The bar lays out the tabs and "+"; the tab list inside it (no box of its own) holds only the tabs, as a tablist must. -->
<div {...rest} bind:this={list} class={cx("flex min-w-0", layout ? LAYOUT_LIST[layout] : under ? UNDER_BOTTOM.list : LIST[variant], klass)} data-tabs={variant}>
	<div role="tablist" aria-label={label} aria-orientation={layout === "auto" ? undefined : variant === "rail" && layout !== "strip" ? "vertical" : "horizontal"} class="contents">
	{#each shown as item, i (item.value)}
		{@const on = item.value === value}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={cx(
				"group flex min-w-0 flex-none items-center gap-1 whitespace-nowrap text-small font-medium transition-colors",
				layout ? LAYOUT_TAB[layout].base : under ? UNDER_BOTTOM.tab : TAB[variant],
				layout ? (on ? LAYOUT_TAB[layout].on : LAYOUT_TAB[layout].off) : on ? ON[variant] : cx("text-fg-muted", !item.disabled && "hovered:text-fg pressed:text-fg"),
				!layout && !on && (variant === "underline" || variant === "chat") && "border-transparent",
				!layout && !on && !item.disabled && (variant !== "underline" || !under) && "hovered:bg-surface-hover pressed:bg-surface-active",
				item.disabled && "cursor-not-allowed opacity-50",
				item.draggable && "cursor-grab active:cursor-grabbing",
			)}
			draggable={item.draggable || !!item.ondrag || (!!onmove && !!item.closable)}
			onpointerenter={(event) => event.pointerType === "mouse" && restOn(item, event.currentTarget as HTMLElement)}
			onpointerleave={leave}
			onpointerdown={leave}
			ondragstart={(event) => {
				leave();
				if (item.ondrag) return item.ondrag(event);
				moving = onmove && item.closable ? item.value : null;
				if (item.ref && item.draggable) startResourceDrag(event, item.ref, item.label);
				else if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
			}}
			ondragend={() => (moving = null)}
			ondragover={(event) => {
				if (moving && moving !== item.value && item.closable) event.preventDefault();
			}}
			ondrop={(event) => {
				if (!moving || moving === item.value || !item.closable) return;
				event.preventDefault();
				onmove?.(moving, item.value);
				moving = null;
			}}
			oncontextmenu={onmenu ? (event) => onmenu(item.value, event) : undefined}
			onauxclick={(event) => {
				if (event.button === 1 && item.closable) {
					event.preventDefault();
					onclose?.(item.value);
				}
			}}
			data-tab={item.value}
			data-show-state={item.show === "focus" ? undefined : item.show}
			data-tab-active={on ? "" : undefined}
			data-tab-preview={item.preview ? "" : undefined}
			data-tab-pinned={item.pinned ? "" : undefined}
			data-resource={item.view?.key}
			data-resource-item={item.ref && item.draggable ? JSON.stringify(resourceItem(item.ref, item.label)) : undefined}
			data-tab-kind={item.ref?.kind}
			data-tab-target={item.ref?.id}
		>
			<svelte:element
				this={item.href ? "a" : "span"}
				{...item.data}
				id={idPrefix ? `${idPrefix}-tab-${item.value}` : undefined}
				aria-controls={idPrefix && hasPanel ? `${idPrefix}-panel` : undefined}
				title={item.title}
				aria-label={item.iconOnly ? item.label : undefined}
				data-tip={item.iconOnly ? item.label : undefined}
				aria-keyshortcuts={item.closable && onclose ? "Delete" : undefined}
				href={item.href}
				role="tab"
				data-show-state={item.show === "focus" ? "focus" : undefined}
				aria-selected={on}
				aria-disabled={item.disabled || undefined}
				tabindex={on ? 0 : -1}
				class={cx(
					"flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-control text-inherit no-underline",
					// The first pane tab starts at the content edge, its text and its underline together.
					// Its ring sits just inside the tab: the strip scrolls sideways, and would cut a ring drawn outside.
					!layout && !under && variant === "underline" && cx("h-full px-3 focus-visible:-outline-offset-2 data-[show-state=focus]:-outline-offset-2", i === 0 && "pl-0"),
					item.disabled && "cursor-not-allowed",
					item.view?.mono && "font-mono font-normal",
				)}
				onclick={() => pick(item)}
				onkeydown={(event: KeyboardEvent) => keydown(event, i)}
			>
				{#if lead}{@render lead(item)}{:else if item.icon}<DragIcon icon={item.icon} draggable={item.draggable} />{/if}
				{#if !item.iconOnly}<span class={cx("min-w-0 truncate", item.preview && "italic", item.unread && "font-semibold text-fg")}>{item.label}</span>{/if}
				{#if item.unread}<span class="size-2 flex-none rounded-full bg-info" data-tab-unread><span class="sr-only">, unread</span></span>{/if}
				{#if item.count !== undefined && item.count !== ""}<span class={cx("flex-none font-normal", on && layout ? COUNT_ON[layout] : "text-fg-muted")}>{item.count}</span>{/if}
				{#if item.diff && (item.diff.additions || item.diff.deletions)}
					<span class="flex flex-none items-center gap-1 font-mono font-normal tabular-nums" data-tab-diff><span class="text-ok-text" aria-hidden="true">+{shortCount(item.diff.additions)}</span><span class="text-danger-text" aria-hidden="true">−{shortCount(item.diff.deletions)}</span><span class="sr-only">, {item.diff.additions} {item.diff.additions === 1 ? "line" : "lines"} added, {item.diff.deletions} removed</span></span>
				{/if}
				{#if item.status}<span class="flex flex-none" data-tab-status={item.status.label.toLowerCase()}><span class="sr-only">, </span><Status label={item.status.label} tone={item.status.tone} title={item.status.title} /></span>{/if}
				{@render end?.(item)}
			</svelte:element>
			{#if item.pinned}
				<button type="button" aria-hidden="true" tabindex={-1} aria-label="Unpin {item.label}" data-tip="Pinned. Unpin" data-tab-unpin disabled={!onpin} class="inline-grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-active hover:text-fg" onclick={() => onpin?.(item.value, false)}>
					<Icon name="pin" size={13} />
				</button>
			{:else if item.closable}
				<button type="button" {...item.closeData} aria-hidden="true" tabindex={-1} aria-label="Close {item.label}" data-tip={item.dirty ? "Unsaved changes. Close" : "Close"} draggable="false" class={cx("inline-grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-control text-fg-muted transition-opacity duration-150 hover:bg-surface-active hover:text-fg", !on && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")} onclick={(event) => (event.preventDefault(), onclose?.(item.value))}>
					{#if item.dirty}
						<span class="h-[7px] w-[7px] rounded-full bg-warn group-hover:hidden"></span>
						<Icon name="close" size={14} class="hidden group-hover:block" />
					{:else}
						<Icon name="close" size={14} />
					{/if}
				</button>
			{/if}
		</div>
	{/each}
	</div>
	{#if onadd}
		<span class="flex flex-none items-center px-1"><IconButton label="New tab" size={32} onclick={onadd}><Icon name="plus" size={16} /></IconButton></span>
	{/if}
</div>
{/snippet}

{#if card && resting}
	<div use:portal use:floating={{ anchor: resting.anchor, placement: "bottom-start", gap: 4 }} class="pointer-events-none z-[60] rounded-panel border border-line bg-surface shadow-overlay" role="tooltip">
		{@render card(resting.item)}
	</div>
{/if}

{#if before || after}
	<div class="flex min-w-0 flex-none items-center gap-1">
		{@render before?.()}
		{@render bar()}
		{@render after?.()}
	</div>
{:else}
	{@render bar()}
{/if}
