<script lang="ts">
	import { onMount, untrack, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { PHONE_BELOW } from "../breakpoints.ts";
	import BottomSheet from "../layout/BottomSheet.svelte";
	import type { MenuPoint } from "./context-menu.ts";
	import { floating } from "./floating.ts";
	import { isTypeahead, menuMove, typeahead } from "./menu-keys.ts";

	interface Props {
		/** Element the menu hangs off; usually the button that opened it. */
		anchor: HTMLElement | null;
		/** A right-click's pointer: the menu opens there (`contextMenuAt`). */
		point?: MenuPoint | null;
		placement?: Placement;
		/** Fixed width in pixels; omit to size to the content (Pane's 200 to 360px). */
		width?: number;
		label?: string;
		/** Escape, a press outside, Tab, or an item being chosen. */
		onclose: () => void;
		/** Set on the panel, for tests and callers that look it up: `{ "data-selection-menu": "3" }`. */
		data?: Record<string, string>;
		/** Drawn in place, not floating (`.p-menu.static`): a menu inside a panel, or the design system's sheets. */
		inline?: boolean;
		/** Pane's wider menu (260px and up). */
		wide?: boolean;
		/** More classes on the `.p-menu` panel (`p-ctx` for a context menu). */
		class?: string;
		/** Below 640px the menu is a bottom sheet (`.p-sheet`, F46); `false` keeps it floating there too. */
		sheet?: boolean;
		children: Snippet;
	}

	let { anchor, point, placement = "bottom-start", width, label = "Menu", onclose, data = {}, inline = false, wide = false, class: klass = "", sheet = true, children }: Props = $props();

	const PHONE = `(max-width: ${PHONE_BELOW - 1}px)`;
	// ui-state: the window is a phone's, so the menu rises from the bottom as a sheet
	let phone = $state(typeof matchMedia === "function" && matchMedia(PHONE).matches);
	onMount(() => {
		if (typeof matchMedia !== "function") return;
		const query = matchMedia(PHONE);
		const on = () => (phone = query.matches);
		query.addEventListener("change", on);
		return () => query.removeEventListener("change", on);
	});
	const asSheet = $derived(sheet && phone && !inline);

	// ui-state: the menu panel, to move focus among its items.
	let panel = $state<HTMLDivElement>();
	/** Where focus goes back to: taken on opening, since an item's own `onselect` may already have cleared what `anchor` reads. */
	const origin = untrack(() => anchor);
	/** What was typed in the last moment, for type to jump. */
	let typed = "";
	let typedAt = 0;

	// A submenu's rows (MenuItem `submenu`) are its own: they are not this menu's to move among.
	const items = () => (panel ? [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])')].filter((el) => el.closest('[role="menu"]') === panel) : []);

	onMount(() => {
		if (inline) return;
		queueMicrotask(() => {
			const list = items();
			(list.find((el) => el.getAttribute("aria-checked") === "true") ?? list[0] ?? panel)?.focus();
		});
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
		if (event.key === "Tab") {
			if (inline || hasControls()) return;
			return onclose();
		}
		const list = items();
		const at = list.indexOf(document.activeElement as HTMLElement);
		let next = menuMove(event.key, at, list.length);
		if (next < 0 && isTypeahead(event)) {
			const now = Date.now();
			typed = now - typedAt < 700 ? typed + event.key : event.key;
			typedAt = now;
			next = typeahead(
				list.map((el) => el.textContent ?? ""),
				at,
				typed,
			);
		}
		if (next < 0) return;
		event.preventDefault();
		list[next]?.focus();
	}

	function click(event: MouseEvent) {
		// MenuItem has already run `onselect`; the menu closes after any choice.
		if ((event.target as HTMLElement).closest('[role^="menuitem"]:not([disabled])')) {
			if (inline) onclose();
			else dismiss();
		}
	}

	const style = $derived(width ? `width:${width}px;min-width:0;max-width:calc(100vw - 16px)` : undefined);
</script>

{#if asSheet}
	<BottomSheet bind:el={panel} {label} role="menu" autofocus={false} onclose={dismiss} onkeydown={keydown} onclick={click} class={["p-sheet-menu", klass]} {...data}>
		{@render children()}
	</BottomSheet>
{:else if inline}
	<div bind:this={panel} role="menu" aria-label={label} tabindex="-1" onkeydown={keydown} onclick={click} class={["p-menu static", wide && "wide", klass]} {style} {...data}>
		{@render children()}
	</div>
{:else}
	<div
		bind:this={panel}
		use:portal
		use:floating={{ anchor, point, placement, onoutside: outside, onescape: dismiss }}
		role="menu"
		aria-label={label}
		tabindex="-1"
		onkeydown={keydown}
		onclick={click}
		class={["p-menu is-open", wide && "wide", klass]}
		{style}
		{...data}
	>
		{@render children()}
	</div>
{/if}
