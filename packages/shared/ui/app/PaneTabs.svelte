<script lang="ts">
	/*
	 * A split pane's tab strip: its tabs (`children`, a `Tabs`), what sits after them (`end`), and a "⋯" with the
	 * pane's menu: Split right, Split down, Close pane, Reset layout. The focused pane's strip has an accent line on top.
	 * Pressing anywhere on it says so (`onfocus`), before what was pressed does its own thing.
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
		/** Split right and Split down: the pane has a tab on screen and another one to keep. */
		canSplit?: boolean;
		/** Close pane: there is another pane to take its room. */
		canClose?: boolean;
		/** Draws the menu open (the catalog, a screenshot). */
		menuOpen?: boolean;
		onsplit?: (side: "right" | "bottom") => void;
		onclosepane?: () => void;
		onreset?: () => void;
		/** A press anywhere on the strip, before what was pressed acts (a tab, its ×, the ⋯). */
		onfocus?: (event: PointerEvent) => void;
		children: Snippet;
		end?: Snippet;
		class?: string;
	}

	let { pane, focused = false, canSplit = false, canClose = false, menuOpen = false, onsplit, onclosepane, onreset, onfocus, children, end, class: klass = "" }: Props = $props();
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
	{@render end?.()}
	<span class="flex flex-none items-center px-1" bind:this={anchor}>
		<IconButton label="Pane options" size={28} variant="bare" haspopup="menu" expanded={open} onclick={() => (open = !open)} data-pane-menu={pane}><Icon name="dots" size={16} /></IconButton>
	</span>
	{#if open}
		<Menu {anchor} placement="bottom-end" width={200} label="Pane" onclose={() => (open = false)} data={{ "data-pane-options": pane }}>
			<MenuItem icon="columns" disabled={!canSplit} onselect={pick(() => onsplit?.("right"))}>Split right</MenuItem>
			<MenuItem icon="rows" disabled={!canSplit} onselect={pick(() => onsplit?.("bottom"))}>Split down</MenuItem>
			<MenuItem icon="close" disabled={!canClose} onselect={pick(onclosepane)}>Close pane</MenuItem>
			<MenuItem icon="refresh" onselect={pick(onreset)}>Reset layout</MenuItem>
		</Menu>
	{/if}
</div>
