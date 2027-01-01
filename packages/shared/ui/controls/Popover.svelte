<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { PHONE_BELOW } from "../breakpoints.ts";
	import BottomSheet from "../layout/BottomSheet.svelte";
	import { focusables, trapTab } from "../dialog-stack.ts";
	import Icon from "../Icon.svelte";
	import { floating } from "./floating.ts";

	interface Props {
		anchor: HTMLElement | null;
		/** Below the anchor unless said; it flips when it does not fit. */
		placement?: Placement;
		/** Width of the content in pixels (padding sits outside it, as in the design): 340 save popover, 380 history popover. */
		width?: number;
		/** Inner padding: 8 for lists (history), 12 for forms (save), 0 when the content brings its own (model picker). */
		padding?: 0 | 8 | 12;
		/** Distance from the anchor in px. */
		gap?: number;
		/** Sideways offset from the anchor edge in px (negative = left). */
		shift?: number;
		/** Scrolls past this height (history popover: 320). */
		maxHeight?: number;
		label: string;
		/** A head with this title and a close button (`.p-popover-head`). */
		title?: string;
		/** Actions at the foot (`.p-popover-foot`). */
		foot?: Snippet;
		/** Tab stays inside while it is open. */
		modal?: boolean;
		/** Where focus goes on opening (a CSS selector inside the popover); else the first control, else the panel. */
		initialFocus?: string;
		/** Escape or a press outside. */
		onclose: () => void;
		/** Below 640px the popover is a bottom sheet (`.p-sheet`, F46); `false` keeps it floating there too. */
		sheet?: boolean;
		children: Snippet;
	}

	let { anchor, placement = "top-start", width = 340, padding = 12, gap, shift, maxHeight, label, title, foot, modal = false, initialFocus, onclose, sheet = true, children }: Props = $props();

	const PHONE = `(max-width: ${PHONE_BELOW - 1}px)`;
	// ui-state: the window is a phone's, so the popover rises from the bottom as a sheet
	let phone = $state(typeof matchMedia === "function" && matchMedia(PHONE).matches);
	onMount(() => {
		if (typeof matchMedia !== "function") return;
		const query = matchMedia(PHONE);
		const on = () => (phone = query.matches);
		query.addEventListener("change", on);
		return () => query.removeEventListener("change", on);
	});
	const asSheet = $derived(sheet && phone);

	// ui-state: the panel, to move focus into it on opening.
	let panel = $state<HTMLDivElement>();
	const side = $derived(placement.split("-")[0]);

	onMount(() => {
		queueMicrotask(() => {
			if (!panel) return;
			const wanted = initialFocus ? panel.querySelector<HTMLElement>(initialFocus) : null;
			(wanted ?? focusables(panel)[0] ?? panel).focus();
		});
	});

	function keydown(event: KeyboardEvent) {
		if (modal && panel) trapTab(event, panel);
	}

	function close() {
		anchor?.focus();
		onclose();
	}
</script>

{#if asSheet}
	<BottomSheet bind:el={panel} {label} {title} {foot} autofocus={false} onclose={close} onkeydown={keydown}>
		<div style="padding:{padding}px 0">{@render children()}</div>
	</BottomSheet>
{:else}
<div
	bind:this={panel}
	use:portal
	use:floating={{
		anchor,
		placement,
		gap,
		shift,
		onoutside: onclose,
		onescape: close,
	}}
	role="dialog"
	aria-label={label}
	aria-modal={modal || undefined}
	tabindex="-1"
	data-side={side}
	onkeydown={keydown}
	class="p-popover is-open overflow-auto"
	style="width:{width + 2 * padding}px;min-width:0;max-width:calc(100vw - 18px);{maxHeight ? `max-height:${maxHeight + 2 * padding + (title ? 34 : 0)}px` : ''}"
>
	{#if title}
		<div class="p-popover-head">
			<span class="min-w-0 flex-1 truncate">{title}</span>
			<button type="button" class="p-ib sm" aria-label="Close" onclick={close}><Icon name="x" class="p-i" /></button>
		</div>
	{/if}
	<div style="padding:{padding}px">{@render children()}</div>
	{#if foot}<div class="p-popover-foot">{@render foot()}</div>{/if}
</div>
{/if}
