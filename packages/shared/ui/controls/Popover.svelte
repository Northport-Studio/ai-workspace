<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { focusables } from "../dialog-stack.ts";
	import { floating } from "./floating.ts";

	interface Props {
		anchor: HTMLElement | null;
		placement?: Placement;
		/** Width in pixels: 340 save popover, 380 history popover. */
		width?: number;
		/** Inner padding: 8 for lists (history), 12 for forms (save), 0 when the content brings its own (model picker). */
		padding?: 0 | 8 | 12;
		/** Scrolls past this height (history popover: 320). */
		maxHeight?: number;
		label: string;
		/** Escape or a press outside. */
		onclose: () => void;
		children: Snippet;
	}

	let { anchor, placement = "top-start", width = 340, padding = 12, maxHeight, label, onclose, children }: Props = $props();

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
		onoutside: onclose,
		onescape: () => {
			anchor?.focus();
			onclose();
		},
	}}
	role="dialog"
	aria-label={label}
	tabindex="-1"
	class="z-[60] overflow-auto rounded-[12px] border border-line-2 bg-surface-3 text-fg shadow-popover outline-none"
	style="width:{width}px;max-width:calc(100vw - 16px);padding:{padding}px;{maxHeight ? `max-height:${maxHeight}px` : ''}"
>
	{@render children()}
</div>
