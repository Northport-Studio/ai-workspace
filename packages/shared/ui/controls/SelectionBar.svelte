<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One thing the selection can do: a button of the bar. */
	export interface SelectionAction {
		id: string;
		label: string;
		/** How many of the selection it acts on, when not all of them. */
		count?: number;
		/** Spans the bar's width (`stack`): the main action. */
		wide?: boolean;
		/** Destructive (close, delete): in the danger colour. */
		danger?: boolean;
		/** `secondary` (bordered, the default) or `ghost` (a quieter button beside them). */
		tone?: "secondary" | "ghost";
		/** Buttons with the same group sit together (`row`): "make", "mark". */
		group?: string;
		icon?: IconName;
		disabled?: boolean;
		/** It opens a menu (a caret after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
		title?: string;
		/** Set on its button, for tests and callers that look it up. */
		data?: Record<string, string>;
		/** `dock`: the label on a phone ("Chat…" for "Add to a chat…"). */
		short?: string;
		/** `dock`: it stays on a phone's bar (the main action, Delete); the others go into More. */
		keep?: boolean;
		/** `dock`: it is always in More, never on the bar. */
		more?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * What is selected and what can be done to it at once, wherever several things are selected: sidebar rows, the
	 * feedback inbox, Uploads, blocks on a board. "N selected", the actions, and Clear.
	 *
	 * - `stack`: a card under a list (the sidebar): the count and Clear, then the actions two to a row.
	 * - `row`: a card that wraps on one line (the feedback inbox): the count, then each group of actions.
	 * - `strip`: no card, one line in a toolbar or along the bottom of a board: the count and the actions.
	 * - `float`: pills over a board, each with the overlay shadow.
	 * - `dock`: one bar floating at the bottom of a list page (Files, Projects): the count in bold, the actions with
	 *   their icons, More, Clear and Shortcuts. On a phone it lies along the bottom edge: the count as a badge, the
	 *   actions marked `keep` with their short label, and More, which holds the rest and Clear. When a wider screen
	 *   still can't fit every action, the last ones not marked `keep` move into More. The caller puts it in a `relative` box the height
	 *   of the page.
	 */
	import { onMount, tick } from "svelte";
	import Icon from "../Icon.svelte";
	import { PHONE_BELOW } from "../breakpoints.ts";
	import { cx } from "../cx.ts";
	import BulkMenu from "./BulkMenu.svelte";

	interface Props {
		count: number;
		/** What the count says; "N selected" by default. */
		text?: string;
		/** The actions that apply to at least one selected thing; none for a viewer. */
		actions: SelectionAction[];
		/** The action going through the selection now: every button waits. */
		running?: string | null;
		/** Names the bar for a screen reader: "Selected projects". */
		label?: string;
		variant?: "stack" | "row" | "strip" | "float" | "dock";
		/** `dock`: how to select, in the Shortcuts button's tooltip ("Select with X, a range with Shift, all with ⌘A"). */
		shortcuts?: string;
		/** Taller targets (a phone). */
		large?: boolean;
		class?: string;
		/** Set on the bar: `{ "data-feedback-selection-bar": "2" }`. */
		data?: Record<string, string>;
		/** Set on the count. */
		countData?: Record<string, string>;
		onaction: (id: string, anchor: HTMLElement) => void;
		/** "Clear": left out, there is none. */
		onclear?: () => void;
	}

	let { count, text, actions, running = null, label = "Selected", variant = "stack", shortcuts, large = false, class: klass = "", data = {}, countData = {}, onaction, onclear }: Props = $props();

	/** `dock`: the phone's bar keeps fewer buttons, so More holds more. */
	let phone = $state(false);
	/** `dock`: the More button, while its menu is open. */
	let moreAt = $state<HTMLElement | null>(null);
	onMount(() => {
		if (variant !== "dock") return;
		const query = window.matchMedia(`(max-width: ${PHONE_BELOW - 1}px)`);
		const read = () => (phone = query.matches);
		read();
		query.addEventListener("change", read);
		return () => query.removeEventListener("change", read);
	});
	/** `dock`: the bar, and how many of its actions went into More because they didn't fit (the last ones not `keep`). */
	let dock = $state<HTMLElement | null>(null);
	let dropped = $state(0);
	$effect(() => {
		const el = dock;
		void actions.length;
		void phone;
		if (!el) return;
		const fit = () => {
			dropped = 0;
			const shrink = () => {
				if (el.scrollWidth <= el.clientWidth || dropped >= onBarAll.filter((action) => !action.keep).length) return;
				dropped += 1;
				void tick().then(shrink);
			};
			void tick().then(shrink);
		};
		const watch = new ResizeObserver(fit);
		watch.observe(el.parentElement ?? el);
		return () => watch.disconnect();
	});
	const onBarAll = $derived(actions.filter((action) => !action.more && (!phone || action.keep)));
	const onBar = $derived.by(() => {
		const spare = onBarAll.filter((action) => !action.keep);
		const gone = new Set(spare.slice(spare.length - dropped));
		return dropped ? onBarAll.filter((action) => !gone.has(action)) : onBarAll;
	});
	const inMore = $derived(actions.filter((action) => !onBar.includes(action)));
	const hasMore = $derived(inMore.length > 0 || (phone && !!onclear));

	const said = $derived(text ?? `${count} selected`);
	const groups = $derived([...new Set(actions.map((a) => a.group ?? ""))].map((group) => ({ group, items: actions.filter((a) => (a.group ?? "") === group) })));
	const height = $derived(large ? "h-11" : variant === "strip" ? "h-9" : "h-8");

	function buttonClass(action: SelectionAction): string {
		const ghost = action.tone === "ghost";
		return cx(
			"inline-flex min-w-0 items-center justify-center gap-1.5 rounded-(--r-2) px-2.5 text-(length:--text-sm)/(--lh) font-medium transition-colors disabled:opacity-50",
			height,
			ghost ? "border-none bg-transparent hovered:bg-(--hover) pressed:bg-(--press)" : "border border-line-strong bg-(--panel) hovered:bg-(--hover) pressed:border-(--text-3) pressed:bg-(--press)",
			variant === "float" && !ghost && "border-line shadow-overlay",
			action.danger ? "text-danger-text" : "text-fg",
			variant === "stack" && cx("truncate", action.wide && "col-span-2"),
		);
	}
</script>

{#snippet button(action: SelectionAction)}
	<button
		type="button"
		class={buttonClass(action)}
		disabled={running !== null || action.disabled}
		aria-busy={running === action.id || undefined}
		aria-haspopup={action.menu ? "menu" : undefined}
		aria-expanded={action.menu ? !!action.expanded : undefined}
		title={action.title ?? (variant === "stack" ? action.label : undefined)}
		data-bulk-action={action.id}
		{...action.data ?? {}}
		onclick={(event) => onaction(action.id, event.currentTarget)}
	>
		{#if action.icon}<Icon name={action.icon} size={14} class="flex-none" />{/if}
		<span class="min-w-0 truncate">{running === action.id ? "Working…" : action.label}</span>
		{#if action.menu}<Icon name="chevron-down" size={16} class="flex-none" />{/if}
	</button>
{/snippet}

{#snippet clear()}
	{#if onclear}<button type="button" class={cx("rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors hovered:bg-(--hover) pressed:bg-(--press)", large ? "min-h-11" : "min-h-8 max-sm:min-h-11")} data-selection-clear onclick={onclear}>Clear</button>{/if}
{/snippet}

{#if variant === "stack"}
	<div class={cx("sticky bottom-2 z-10 flex flex-none animate-rise-in flex-col gap-2 rounded-(--r-3) border border-line-strong bg-(--panel) px-3 py-2 shadow-overlay", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<div class="flex items-center gap-2">
			<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-fg" aria-live="polite" data-selection-count {...countData}>{said}</span>
			{@render clear()}
		</div>
		{#if actions.length}
			<div class="grid grid-cols-2 gap-1.5" data-selection-actions>
				{#each actions as action (action.id)}{@render button(action)}{/each}
			</div>
		{/if}
	</div>
{:else if variant === "row"}
	<div class={cx("sticky bottom-3 z-10 flex animate-rise-in flex-wrap items-center gap-x-3 gap-y-2 rounded-(--r-3) border border-line-strong bg-(--panel) px-3 py-2 shadow-overlay", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="min-w-0 flex-1 basis-[160px] text-(length:--text-sm)/(--lh) text-fg" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each groups as { group, items } (group)}
			<div class="flex flex-wrap items-center gap-[6px]" data-selection-group={group || undefined}>
				{#each items as action (action.id)}{@render button(action)}{/each}
				{#if onclear && group === groups.at(-1)?.group}{@render clear()}{/if}
			</div>
		{/each}
		{#if onclear && !groups.length}{@render clear()}{/if}
	</div>
{:else if variant === "strip"}
	<div class={cx("flex min-w-0 items-center gap-2", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class={cx("min-w-0 truncate text-(length:--text-sm)/(--lh)", large ? "flex-1 text-(--text-2)" : "font-medium text-accent-text")} aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
		{@render clear()}
	</div>
{:else if variant === "dock"}
	{@const DOCK_BUTTON = "inline-flex h-8 flex-none items-center justify-center gap-2 rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) font-medium transition-colors disabled:opacity-50 max-sm:h-11"}
	<div
		class={cx(
			"absolute inset-x-4 bottom-4 z-30 mx-auto flex h-12 w-fit max-w-[calc(100%-32px)] animate-rise-in items-center gap-2 overflow-x-auto rounded-(--r-3) border border-line-overlay bg-(--panel) pr-2 pl-4 text-(length:--text-sm)/(--lh) whitespace-nowrap shadow-overlay",
			"max-sm:inset-x-0 max-sm:bottom-0 max-sm:mx-0 max-sm:h-14 max-sm:w-auto max-sm:max-w-none max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:shadow-none",
			klass,
		)}
		role="toolbar"
		aria-label={label}
		data-selection-bar={count}
		{...data}
		bind:this={dock}
	>
		<b class="flex-none font-bold text-fg max-sm:mr-auto max-sm:rounded-(--r-2) max-sm:bg-(--press) max-sm:px-2 max-sm:py-1" aria-live="polite" data-selection-count {...countData}>{said}</b>
		{#each onBar as action (action.id)}
			<button
				type="button"
				class={cx(DOCK_BUTTON, "border-line-strong bg-transparent hovered:bg-(--hover) pressed:bg-(--press)", action.danger ? "text-danger-text" : "text-fg")}
				disabled={running !== null || action.disabled}
				aria-busy={running === action.id || undefined}
				aria-haspopup={action.menu ? "menu" : undefined}
				aria-expanded={action.menu ? !!action.expanded : undefined}
				aria-label={phone && action.short ? action.label : undefined}
				title={action.title}
				data-bulk-action={action.id}
				{...action.data ?? {}}
				onclick={(event) => onaction(action.id, event.currentTarget)}
			>
				{#if action.icon}<Icon name={action.icon} size={16} class="flex-none" />{/if}
				<span>{running === action.id ? "Working…" : phone ? (action.short ?? action.label) : action.label}</span>
			</button>
		{/each}
		{#if hasMore}
			<button type="button" class={cx(DOCK_BUTTON, "border-line-strong bg-transparent text-fg hovered:bg-(--hover) pressed:bg-(--press) max-sm:w-11 max-sm:px-0")} aria-haspopup="menu" aria-expanded={!!moreAt} aria-label="More bulk actions" data-tip={phone ? "More bulk actions" : undefined} data-selection-more onclick={(event) => (moreAt = moreAt ? null : event.currentTarget)}>
				<Icon name="ellipsis" size={16} class="flex-none" /><span class="max-sm:hidden">More</span>
			</button>
		{/if}
		{#if onclear && !phone}<button type="button" class={cx(DOCK_BUTTON, "border-transparent bg-transparent text-(--text-2) hovered:bg-(--hover) hovered:text-fg")} data-selection-clear onclick={onclear}>Clear</button>{/if}
		{#if shortcuts && !phone}
			<button type="button" class={cx(DOCK_BUTTON, "border-transparent bg-transparent text-(--text-2) hovered:bg-(--hover) hovered:text-fg")} aria-label={`Shortcuts: ${shortcuts}`} data-tip={shortcuts} data-selection-shortcuts>
				<Icon name="circle-help" size={16} class="flex-none" />Shortcuts
			</button>
		{/if}
	</div>
	{#if moreAt}
		<BulkMenu anchor={moreAt} {count} text={said} label={`More actions for ${said}`} actions={inMore} {running} onaction={(id, anchor) => ((moreAt = null), onaction(id, anchor))} onclear={phone && onclear ? () => ((moreAt = null), onclear()) : undefined} onclose={() => (moreAt = null)} />
	{/if}
{:else}
	<div class={cx("flex animate-rise-in items-center justify-end gap-2", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="rounded-(--r-2) bg-(--panel) px-2 py-1 text-(length:--text-sm)/(--lh) text-(--text-2) shadow-overlay" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
	</div>
{/if}
