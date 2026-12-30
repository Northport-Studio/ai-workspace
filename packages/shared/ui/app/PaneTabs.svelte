<script lang="ts">
	/*
	 * A pane's tab strip: its tabs (`children`, a `Tabs`), what sits after them (`end`), the pane's zoom when it is not
	 * 100 % (pressing it goes back to 100 %), and a "⋯" with the pane's menu: Split right, Split down, Move to new pane,
	 * Zoom in / out / 100 %, Reload, Open in a new window, Close others, Close pane, Reset layout. The focused pane's
	 * strip has an accent line on top. Pressing anywhere on it says so (`onfocus`), before what was pressed acts.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		/** The pane's id, on `data-pane-strip`. */
		pane: string;
		focused?: boolean;
		/** Split right, Split down and Move to new pane: the pane has a tab on screen and another one to keep. */
		canSplit?: boolean;
		/** Close pane: there is another pane to take its room. */
		canClose?: boolean;
		/** The pane's zoom in percent (50–200); 100 shows nothing. */
		zoom?: number;
		/** Draws the menu open (the catalog, a screenshot). */
		menuOpen?: boolean;
		onsplit?: (side: "right" | "bottom") => void;
		/** Move to new pane: the tab on screen goes to a new pane at the right. */
		onmove?: () => void;
		/** One step in (1), out (-1) or back to 100 % (0). */
		onzoom?: (direction: 1 | -1 | 0) => void;
		onreload?: () => void;
		onwindow?: () => void;
		oncloseothers?: () => void;
		onclosepane?: () => void;
		onreset?: () => void;
		/** A press anywhere on the strip, before what was pressed acts (a tab, its ×, the ⋯). */
		onfocus?: (event: PointerEvent) => void;
		children: Snippet;
		end?: Snippet;
		class?: string;
	}

	let { pane, focused = false, canSplit = false, canClose = false, zoom = 100, menuOpen = false, onsplit, onmove, onzoom, onreload, onwindow, oncloseothers, onclosepane, onreset, onfocus, children, end, class: klass = "" }: Props = $props();
	let anchor = $state<HTMLElement | null>(null);
	let open = $state(false);
	$effect(() => {
		if (menuOpen) open = true;
	});
	const pick = (run?: () => void) => () => {
		open = false;
		run?.();
	};
</script>

<div class={["relative flex flex-none items-stretch border-b border-line bg-bg-subtle", klass]} data-tab-strip data-pane-strip={pane} data-pane-focused={focused ? "" : undefined} onpointerdowncapture={(event) => onfocus?.(event)}>
	{#if focused}<span class="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-accent" aria-hidden="true" data-pane-focus-line></span>{/if}
	{@render children()}
	{#if zoom !== 100}
		<span class="flex flex-none items-center px-1">
			<button type="button" class="rounded-(--r-2) border border-line bg-bg px-1.5 py-0.5 text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2) hover:bg-(--hover)" aria-label={`Zoom ${zoom} %, back to 100 %`} data-tip="Back to 100 % (⌘0)" data-pane-zoom={zoom} onclick={() => onzoom?.(0)}>{zoom} %</button>
		</span>
	{/if}
	{@render end?.()}
	<span class="flex flex-none items-center px-1" bind:this={anchor}>
		<IconButton label="Pane options" size={28} variant="bare" haspopup="menu" expanded={open} onclick={() => (open = !open)} data-pane-menu={pane}><Icon name="ellipsis" size={16} /></IconButton>
	</span>
	{#if open}
		<Menu {anchor} placement="bottom-end" width={220} label="Pane" onclose={() => (open = false)} data={{ "data-pane-options": pane }}>
			<MenuItem icon="columns-2" disabled={!canSplit} onselect={pick(() => onsplit?.("right"))}>Split right</MenuItem>
			<MenuItem icon="rows-2" disabled={!canSplit} onselect={pick(() => onsplit?.("bottom"))}>Split down</MenuItem>
			{#if onmove}<MenuItem icon="external-link" disabled={!canSplit} onselect={pick(onmove)}>Move to new pane</MenuItem>{/if}
			{#if onzoom}
				<MenuItem icon="plus" disabled={zoom >= 200} onselect={pick(() => onzoom?.(1))} hint="⌘+">Zoom in</MenuItem>
				<MenuItem icon="minus" disabled={zoom <= 50} onselect={pick(() => onzoom?.(-1))} hint="⌘−">Zoom out</MenuItem>
				<MenuItem disabled={zoom === 100} onselect={pick(() => onzoom?.(0))} hint={`${zoom} %`}>Zoom 100 %</MenuItem>
			{/if}
			{#if onreload}<MenuItem icon="refresh-cw" onselect={pick(onreload)}>Reload</MenuItem>{/if}
			{#if onwindow}<MenuItem icon="external-link" onselect={pick(onwindow)}>Open in a new window</MenuItem>{/if}
			{#if oncloseothers}<MenuItem onselect={pick(oncloseothers)}>Close others</MenuItem>{/if}
			<MenuItem icon="x" disabled={!canClose} onselect={pick(onclosepane)}>Close pane</MenuItem>
			{#if onreset}<MenuItem icon="refresh-cw" onselect={pick(onreset)}>Reset layout</MenuItem>{/if}
		</Menu>
	{/if}
</div>
