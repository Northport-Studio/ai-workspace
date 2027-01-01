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
	 * feedback inbox, Uploads, blocks on a board. "N selected", the actions, and Clear. Pane's `.p-bulkbar` and
	 * `.p-btn sm` (F52); the layouts below are this file's own, on Pane tokens.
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
	let phone = $state(false); // ui-state: the window is a phone's
	/** `dock`: the More button, while its menu is open. */
	let moreAt = $state<HTMLElement | null>(null); // ui-state: the More menu's anchor
	onMount(() => {
		if (variant !== "dock") return;
		const query = window.matchMedia(`(max-width: ${PHONE_BELOW - 1}px)`);
		const read = () => (phone = query.matches);
		read();
		query.addEventListener("change", read);
		return () => query.removeEventListener("change", read);
	});
	/** `dock`: the bar, and how many of its actions went into More because they didn't fit (the last ones not `keep`). */
	let dock = $state<HTMLElement | null>(null); // ui-state: the dock, measured
	let dropped = $state(0); // ui-state: how many actions did not fit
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

	function buttonClass(action: SelectionAction, dockButton = false): string {
		const ghost = action.tone === "ghost";
		return cx(
			"p-btn",
			!large && !dockButton && "sm",
			ghost ? (action.danger ? "danger-ghost" : "ghost") : action.danger && "is-danger",
			variant === "float" && !ghost && "is-raised",
			variant === "stack" && action.wide && "wide",
			large && "lg",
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
		{#if action.icon}<Icon name={action.icon} class="p-i sm" />{/if}
		<span class="label">{running === action.id ? "Working…" : action.label}</span>
		{#if action.menu}<Icon name="chevron-down" class="p-i sm" />{/if}
	</button>
{/snippet}

{#snippet clear()}
	{#if onclear}<button type="button" class={cx("p-btn ghost", large ? "lg" : "sm")} data-selection-clear onclick={onclear}>Clear</button>{/if}
{/snippet}

{#if variant === "stack"}
	<div class={cx("sel stack", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<div class="head">
			<span class="p-bulk-count said" aria-live="polite" data-selection-count {...countData}>{said}</span>
			{@render clear()}
		</div>
		{#if actions.length}
			<div class="grid" data-selection-actions>
				{#each actions as action (action.id)}{@render button(action)}{/each}
			</div>
		{/if}
	</div>
{:else if variant === "row"}
	<div class={cx("sel row", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="p-bulk-count said grow" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each groups as { group, items } (group)}
			<div class="group" data-selection-group={group || undefined}>
				{#each items as action (action.id)}{@render button(action)}{/each}
				{#if onclear && group === groups.at(-1)?.group}{@render clear()}{/if}
			</div>
		{/each}
		{#if onclear && !groups.length}{@render clear()}{/if}
	</div>
{:else if variant === "strip"}
	<div class={cx("strip", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class={cx("p-bulk-count said", large ? "grow quiet" : "accent")} aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
		{@render clear()}
	</div>
{:else if variant === "dock"}
	<div class={cx("p-bulkbar float dock", klass)} role="toolbar" aria-label={label} data-selection-bar={count} {...data} bind:this={dock}>
		<b class="p-bulk-count said" aria-live="polite" data-selection-count {...countData}>{said}</b>
		{#each onBar as action (action.id)}
			<button
				type="button"
				class={buttonClass(action, true)}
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
				{#if action.icon}<Icon name={action.icon} class="p-i" />{/if}
				<span>{running === action.id ? "Working…" : phone ? (action.short ?? action.label) : action.label}</span>
			</button>
		{/each}
		{#if hasMore}
			<button type="button" class="p-btn more" aria-haspopup="menu" aria-expanded={!!moreAt} aria-label="More bulk actions" data-tip={phone ? "More bulk actions" : undefined} data-selection-more onclick={(event) => (moreAt = moreAt ? null : event.currentTarget)}>
				<Icon name="ellipsis" class="p-i" /><span class="wide-only">More</span>
			</button>
		{/if}
		{#if onclear && !phone}<button type="button" class="p-btn ghost" data-selection-clear onclick={onclear}>Clear</button>{/if}
		{#if shortcuts && !phone}
			<button type="button" class="p-btn ghost" aria-label={`Shortcuts: ${shortcuts}`} data-tip={shortcuts} data-selection-shortcuts>
				<Icon name="circle-help" class="p-i" />Shortcuts
			</button>
		{/if}
	</div>
	{#if moreAt}
		<BulkMenu anchor={moreAt} {count} text={said} label={`More actions for ${said}`} actions={inMore} {running} onaction={(id, anchor) => ((moreAt = null), onaction(id, anchor))} onclear={phone && onclear ? () => ((moreAt = null), onclear()) : undefined} onclose={() => (moreAt = null)} />
	{/if}
{:else}
	<div class={cx("float-bar", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="p-bulk-count said pill" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
	</div>
{/if}

<style>
	.said {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-sm);
		line-height: var(--lh);
		color: var(--text);
	}
	.said.grow {
		flex: 1 1 160px;
	}
	.said.quiet {
		color: var(--text-2);
		font-weight: 400;
	}
	.said.accent {
		color: var(--accent-text);
	}
	.label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.p-btn.is-danger,
	.p-btn.is-danger :global(.p-i) {
		color: var(--danger-text);
	}
	.p-btn.is-raised {
		box-shadow: var(--shadow-2), var(--pop-ring);
	}
	.p-btn:disabled {
		opacity: 0.5;
	}
	.sel {
		position: sticky;
		z-index: 10;
		display: flex;
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: var(--shadow-2), var(--pop-ring);
		padding: var(--s2) var(--s3);
		animation: p-pop var(--t) var(--ease);
	}
	.stack {
		bottom: var(--s2);
		flex: none;
		flex-direction: column;
		gap: var(--s2);
	}
	.stack .head {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.stack .head .said {
		flex: 1;
	}
	.stack .grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
	}
	.stack .grid .p-btn {
		min-width: 0;
		justify-content: center;
	}
	.stack .grid .p-btn.wide {
		grid-column: span 2;
	}
	.row {
		bottom: var(--s3);
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s3);
	}
	.row .group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.strip {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: var(--s2);
	}
	.float-bar {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--s2);
		animation: p-pop var(--t) var(--ease);
	}
	.float-bar .pill {
		border-radius: var(--r-2);
		background: var(--raised);
		padding: var(--s1) var(--s2);
		color: var(--text-2);
		box-shadow: var(--shadow-2), var(--pop-ring);
	}
	.dock {
		left: var(--s4);
		right: var(--s4);
		bottom: var(--s4);
		transform: none;
		z-index: 30;
		margin: 0 auto;
		width: fit-content;
		max-width: calc(100% - 2 * var(--s4));
		height: 48px;
		gap: var(--s2);
		overflow-x: auto;
	}
	.dock .said {
		flex: none;
		font-weight: 600;
	}
	@media (max-width: 639px) {
		.dock {
			left: 0;
			right: 0;
			bottom: 0;
			width: auto;
			max-width: none;
			height: 56px;
			border-radius: 0;
			box-shadow: 0 -1px 0 var(--line);
		}
		.dock .said {
			margin-right: auto;
			border-radius: var(--r-2);
			background: var(--press);
			padding: var(--s1) var(--s2);
		}
		.dock .p-btn {
			min-height: 44px;
		}
		.dock .more {
			width: 44px;
			padding: 0;
			justify-content: center;
		}
		.dock .wide-only {
			display: none;
		}
	}
</style>
