<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { focusables } from "../dialog-stack.ts";
	import { floating } from "./floating.ts";

	interface Props {
		anchor: HTMLElement | null;
		placement?: Placement;
		/** Width of the content in pixels (padding and border sit outside it, as in the design): 340 save popover, 380 history popover. */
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
		/** Escape or a press outside. */
		onclose: () => void;
		children: Snippet;
	}

	let { anchor, placement = "top-start", width = 340, padding = 12, gap, shift, maxHeight, label, onclose, children }: Props = $props();

	let panel = $state<HTMLDivElement>();

	onMount(() => {
		queueMicrotask(() => (panel ? (focusables(panel)[0] ?? panel).focus() : undefined));
	});
</script>

<div
	bind:this={panel}
	use:portal
	use:floating={{
		anchor,
		placement,
		gap,
		shift,
		onoutside: onclose,
		onescape: () => {
			anchor?.focus();
			onclose();
		},
	}}
	role="dialog"
	aria-label={label}
	tabindex="-1"
	class="z-[60] box-content animate-rise-in overflow-auto rounded-panel border border-line-overlay bg-surface text-fg shadow-overlay outline-none"
	style="width:{width}px;max-width:calc(100vw - {18 + 2 * padding}px);padding:{padding}px;{maxHeight ? `max-height:${maxHeight}px` : ''}"
>
	{@render children()}
</div>
