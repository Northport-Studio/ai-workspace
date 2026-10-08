<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { floating } from "./floating.ts";

	interface Props {
		/** Element the menu hangs off; usually the button that opened it. */
		anchor: HTMLElement | null;
		placement?: Placement;
		/** Fixed width in pixels; omit to size to the content. */
		width?: number;
		label?: string;
		/** Escape, a press outside, Tab, or an item being chosen. */
		onclose: () => void;
		children: Snippet;
	}

	let { anchor, placement = "bottom-start", width, label = "Menu", onclose, children }: Props = $props();

	let panel = $state<HTMLDivElement>();

	const items = () => (panel ? [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')] : []);

	onMount(() => {
		queueMicrotask(() => (items()[0] ?? panel)?.focus());
	});

	/** Closes and hands focus back to the anchor. */
	function dismiss() {
		anchor?.focus();
		onclose();
	}

	function keydown(event: KeyboardEvent) {
		const list = items();
		const at = list.indexOf(document.activeElement as HTMLElement);
		let next = -1;
		if (event.key === "ArrowDown") next = at + 1 >= list.length ? 0 : at + 1;
		else if (event.key === "ArrowUp") next = at <= 0 ? list.length - 1 : at - 1;
		else if (event.key === "Home") next = 0;
		else if (event.key === "End") next = list.length - 1;
		else if (event.key === "Tab") return onclose();
		else return;
		event.preventDefault();
		list[next]?.focus();
	}

	function click(event: MouseEvent) {
		// MenuItem has already run `onselect`; the menu closes after any choice.
		if ((event.target as HTMLElement).closest('[role^="menuitem"]:not([disabled])')) dismiss();
	}
</script>

<div
	bind:this={panel}
	use:portal
	use:floating={{ anchor, placement, onoutside: onclose, onescape: dismiss }}
	role="menu"
	aria-label={label}
	tabindex="-1"
	onkeydown={keydown}
	onclick={click}
	class="z-[60] flex flex-col rounded-panel border border-line-strong bg-surface p-[5px] text-fg shadow-overlay outline-none"
	style={width ? `width:${width}px` : undefined}
>
	{@render children()}
</div>
