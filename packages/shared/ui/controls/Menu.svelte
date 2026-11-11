<script lang="ts">
	import { onMount, untrack, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import type { MenuPoint } from "./context-menu.ts";
	import { floating } from "./floating.ts";

	interface Props {
		/** Element the menu hangs off; usually the button that opened it. */
		anchor: HTMLElement | null;
		/** A right-click's pointer: the menu opens there (`contextMenuAt`). */
		point?: MenuPoint | null;
		placement?: Placement;
		/** Fixed width in pixels; omit to size to the content. */
		width?: number;
		label?: string;
		/** Escape, a press outside, Tab, or an item being chosen. */
		onclose: () => void;
		/** Set on the panel, for tests and callers that look it up: `{ "data-selection-menu": "3" }`. */
		data?: Record<string, string>;
		children: Snippet;
	}

	let { anchor, point, placement = "bottom-start", width, label = "Menu", onclose, data = {}, children }: Props = $props();

	let panel = $state<HTMLDivElement>();
	/** Where focus goes back to: taken on opening, since an item's own `onselect` may already have cleared what `anchor` reads. */
	const origin = untrack(() => anchor);

	const items = () => (panel ? [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')] : []);

	onMount(() => {
		queueMicrotask(() => (items()[0] ?? panel)?.focus());
	});

	/** Closes and hands focus back to the anchor. */
	function dismiss() {
		origin?.focus();
		onclose();
	}

	/** A select inside the menu ("What the AI may read"): its keys are its own, and Tab moves between the controls. */
	const inControl = (target: EventTarget | null) => target instanceof Element && !!target.closest('[role="combobox"], input, textarea');
	const hasControls = () => !!panel?.querySelector('[role="combobox"], input, textarea');

	/** A press in the list of a select that lives in this menu is not a press outside it: the list is drawn at the end of the page. */
	function outside(event?: PointerEvent) {
		const list = event?.target instanceof Element ? event.target.closest('[role="listbox"]') : null;
		if (list?.id && panel?.querySelector(`[aria-controls="${CSS.escape(list.id)}"]`)) return;
		onclose();
	}

	function keydown(event: KeyboardEvent) {
		if (inControl(event.target)) return;
		if (event.key === "Tab" && hasControls()) return;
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
	use:floating={{ anchor, point, placement, onoutside: outside, onescape: dismiss }}
	role="menu"
	aria-label={label}
	tabindex="-1"
	onkeydown={keydown}
	onclick={click}
	class="z-[60] flex animate-rise-in flex-col rounded-panel border border-line-overlay bg-surface p-1.5 text-fg shadow-overlay outline-none"
	style={width ? `width:${width}px` : undefined}
	{...data}
>
	{@render children()}
</div>
