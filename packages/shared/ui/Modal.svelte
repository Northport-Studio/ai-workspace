<script lang="ts" module>
	/** Context key: `DialogHeader` puts the dialog's title under this id, so the title names the dialog. */
	export const DIALOG_TITLE = "yard:dialog-title";
	export type DialogTitle = { id: string; present: boolean };
</script>

<script lang="ts">
	import { onMount, setContext, type Snippet } from "svelte";
	import { overlayArea, portal } from "./anchor.ts";
	import { dialogZ, focusables, isTopmost, onDialogsChange, raiseDialog, registerDialog, trapTab } from "./dialog-stack.ts";
	import { centered, centeredIn, clampRect, EDGES, moveRect, resizeRect, type Edge, type Rect } from "./window-geometry.ts";
	import { PHONE_BELOW } from "./breakpoints.ts";

	interface Props {
		/** Maximum width of the content in pixels (the 1px border sits outside it, as in the design): 460 confirm, 520 share/settings, 560 new workspace, 600 create spec. A window opens at this width. */
		width?: number;
		/** The accessible name when the dialog has no `DialogHeader`; with one, its title names the dialog (`aria-labelledby` wins) and this stays as `aria-label` for selectors. */
		label: string;
		/** Fixed height in pixels (never more than the window) for a dialog whose content changes, such as tabbed settings: 620. Omit to fit the content. A window opens at this height. */
		height?: number;
		/** On a phone (below 640px) the dialog fills the window instead of floating over it. */
		sheet?: boolean;
		/** Drag the dialog around by its header (any element marked `data-window-handle`, such as `DialogHeader`). */
		draggable?: boolean;
		/** Resize the dialog from its edges and corners, down to `minWidth` × `minHeight`. */
		resizable?: boolean;
		/** With a scrim that blocks the page (the default). `false` makes it a window: the page around it stays usable, and several can be open at once. */
		modal?: boolean;
		minWidth?: number;
		minHeight?: number;
		/** `top`: hangs near the top of the window instead of in its middle (the command palette, whose list grows downward). */
		align?: "center" | "top";
		/** A window (`draggable`/`resizable`) opens inside this element, inset from its edges and shrunk to fit, centred on the page as far as that allows: the canvas a block's window opens over, so the page's head stays clear. */
		within?: HTMLElement | null;
		/** Clicking the scrim or pressing Escape calls this. Omit to make the dialog modal-only. */
		onclose?: () => void;
		children: Snippet;
		/** `data-*` attributes for the outermost element. It is moved to the end of `<body>`, so markers on a parent do not reach it. */
		[data: `data-${string}`]: string | undefined;
	}

	let { width = 520, height, sheet = false, draggable = false, resizable = false, modal = true, minWidth = 320, minHeight = 200, align = "center", within, label, onclose, children, ...data }: Props = $props();

	const uid = $props.id();
	const title = $state<DialogTitle>({ id: `${uid}-title`, present: false });
	setContext(DIALOG_TITLE, title);

	let panel = $state<HTMLDivElement>();
	let id = $state<symbol | null>(null);
	let z = $state(50);
	/** Where a window is; null for a plain dialog and until a window has been measured. Never remembered: each open starts centred. */
	let rect = $state<Rect | null>(null);
	const windowed = $derived(draggable || resizable);
	/** On a phone (below `PHONE_BELOW`) a sheet fills the screen, so it neither moves nor resizes. */
	let narrow = $state(false);
	const free = $derived(windowed && !(sheet && narrow));

	onMount(() => {
		const entry = registerDialog();
		id = entry.id;
		z = dialogZ(entry.id);
		const unsubscribe = onDialogsChange(() => (z = dialogZ(entry.id)));
		const previous = document.activeElement as HTMLElement | null;
		const measure = () => (narrow = window.innerWidth < PHONE_BELOW);
		measure();
		if (windowed && panel) {
			const natural = height ?? panel.offsetHeight;
			const { width: vw, height: vh } = overlayArea(panel);
			rect = within ? centeredIn(width, natural, vw, vh, areaOf(within, panel)) : centered(width, natural, vw, vh);
		}
		// A field marked `data-autofocus` (the text of a dialog that is mostly typing) takes the focus, else the first control.
		queueMicrotask(() => (panel ? (panel.querySelector<HTMLElement>("[data-autofocus]") ?? focusables(panel)[0] ?? panel).focus() : undefined));
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id) || !panel) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				onclose?.();
			} else if (modal) {
				trapTab(event, panel);
			}
		};
		// A smaller browser window pulls windows back so at least half of each stays visible.
		const onResize = () => {
			measure();
			if (rect) rect = clampRect(rect, overlayArea(panel).width, overlayArea(panel).height);
		};
		document.addEventListener("keydown", onKey, true);
		window.addEventListener("resize", onResize);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			window.removeEventListener("resize", onResize);
			unsubscribe();
			entry.release();
			// Focus goes back where it was, unless what was done in the dialog moved it somewhere else already.
			const active = document.activeElement;
			if (!active || active === document.body || panel?.contains(active)) previous?.focus?.();
		};
	});

	/** Where `element` is, in the coordinates of the layer the window is fixed in. */
	function areaOf(element: HTMLElement, node: HTMLElement): Rect {
		const box = element.getBoundingClientRect();
		const origin = node.closest<HTMLElement>("[data-portal-root]")?.getBoundingClientRect() ?? { left: 0, top: 0 };
		return { x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height };
	}

	/** Follows the pointer from `event` until it is released, with the distance moved so far. */
	function track(event: PointerEvent, move: (dx: number, dy: number) => void, cursor: string): void {
		event.preventDefault();
		const x0 = event.clientX;
		const y0 = event.clientY;
		const target = event.currentTarget as HTMLElement;
		target.setPointerCapture?.(event.pointerId);
		const body = document.body.style;
		const before = { cursor: body.cursor, select: body.userSelect };
		body.cursor = cursor;
		body.userSelect = "none";
		const onMove = (next: PointerEvent) => move(next.clientX - x0, next.clientY - y0);
		const onUp = () => {
			body.cursor = before.cursor;
			body.userSelect = before.select;
			target.removeEventListener("pointermove", onMove);
			target.removeEventListener("pointerup", onUp);
			target.removeEventListener("pointercancel", onUp);
		};
		target.addEventListener("pointermove", onMove);
		target.addEventListener("pointerup", onUp);
		target.addEventListener("pointercancel", onUp);
	}

	function raise(): void {
		if (id) raiseDialog(id);
	}

	/** A press on a header (`data-window-handle`) drags the window; one on a button or field inside it does not. */
	function onPanelDown(event: PointerEvent): void {
		raise();
		if (!draggable || !free || !rect || event.button !== 0) return;
		const target = event.target as HTMLElement;
		if (!target.closest("[data-window-handle]") || target.closest("button, a, input, textarea, select, [contenteditable='true'], [data-no-window-drag]")) return;
		const start = rect;
		// Captured on the panel, so the drag goes on over iframes and editors.
		track(event, (dx, dy) => (rect = moveRect(start, dx, dy, overlayArea(panel).width, overlayArea(panel).height)), "grabbing");
	}

	function onEdgeDown(event: PointerEvent, edge: Edge): void {
		if (!rect || event.button !== 0) return;
		event.stopPropagation();
		raise();
		const start = rect;
		const min = { w: Math.min(minWidth, start.w), h: Math.min(minHeight, start.h) };
		track(event, (dx, dy) => (rect = resizeRect(start, edge, dx, dy, min, overlayArea(panel).width, overlayArea(panel).height)), `${edge}-resize`);
	}

	const EDGE_CLASS: Record<Edge, string> = {
		n: "top-[-3px] left-[8px] right-[8px] h-[6px] cursor-n-resize",
		s: "bottom-[-3px] left-[8px] right-[8px] h-[6px] cursor-s-resize",
		e: "right-[-3px] top-[8px] bottom-[8px] w-[6px] cursor-e-resize",
		w: "left-[-3px] top-[8px] bottom-[8px] w-[6px] cursor-w-resize",
		ne: "right-[-4px] top-[-4px] h-[12px] w-[12px] cursor-ne-resize",
		nw: "left-[-4px] top-[-4px] h-[12px] w-[12px] cursor-nw-resize",
		se: "right-[-4px] bottom-[-4px] h-[12px] w-[12px] cursor-se-resize",
		sw: "left-[-4px] bottom-[-4px] h-[12px] w-[12px] cursor-sw-resize",
	};

	const placed = $derived(free && rect !== null);
	const style = $derived(
		placed && rect
			? `position:fixed;left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`
			: `max-width:${width}px${height ? `;height:${height}px` : ""}${windowed && !rect ? ";visibility:hidden" : ""}`,
	);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	use:portal={true}
	class={[
		"fixed inset-0 flex justify-center p-6",
		align === "top" ? "items-start max-sm:p-0 min-[640px]:pt-24" : "items-center",
		modal ? "bg-scrim" : "pointer-events-none",
		sheet && "max-sm:p-0",
	]}
	style="z-index:{z}"
	data-window={windowed ? "" : undefined}
	{...data}
	onclick={() => modal && onclose?.()}
>
	<div
		bind:this={panel}
		role="dialog"
		aria-modal={modal}
		aria-labelledby={title.present ? title.id : undefined}
		aria-label={label}
		tabindex="-1"
		class={[
			"flex max-h-full w-full flex-col rounded-panel border border-line bg-surface text-fg shadow-overlay outline-none",
			align === "top" && "h-fit max-sm:rounded-none max-sm:border-x-0 max-sm:border-t-0",
			placed ? "box-border" : "box-content",
			!modal && "pointer-events-auto",
			sheet && "max-sm:box-border max-sm:!h-full max-sm:!max-w-none max-sm:rounded-none max-sm:border-0",
		]}
		{style}
		onclick={(e) => e.stopPropagation()}
		onpointerdowncapture={onPanelDown}
	>
		<div class={["flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel", align === "top" && "max-sm:rounded-none"]}>
			{@render children()}
		</div>
		{#if resizable && placed}
			{#each EDGES as edge (edge)}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="absolute z-[1] {EDGE_CLASS[edge]}" data-window-edge={edge} onpointerdown={(event) => onEdgeDown(event, edge)}></div>
			{/each}
		{/if}
	</div>
</div>
