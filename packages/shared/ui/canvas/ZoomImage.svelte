<script lang="ts">
	import { type Snippet, untrack } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { clampView, fittedSize, fittedView, isFitted, minScale, movable, zoomAt, zoomMax, type ZoomBox, type ZoomPlace, type ZoomView } from "./zoom-view.ts";

	const STEP = 1.5;
	/** How far, in pixels, a pointer may move between down and up and still be a click rather than a drag. */
	const CLICK_SLOP = 4;

	interface Props {
		src: string;
		alt: string;
		/** Classes of the frame, its height above all: the picture opens fitted on its shorter side within it. */
		frame?: string;
		class?: string;
		/** The frame takes the picture's proportions, its height capped by a `max-h-…` in `frame`; a wide picture then shows whole. */
		aspect?: boolean;
		/** Drawn over the picture, inside the zoomed layer, at the picture's size: children placed in percent move and grow with it. Gets the zoom (1 is fitted). */
		overlay?: Snippet<[number]>;
		/** Drawn over the frame, outside the zoomed layer and not clipped by it (a popover): gets where the picture is now. */
		floating?: Snippet<[ZoomPlace]>;
		/** A click on the picture that did not drag it, at `x`, `y` (0–1 across and down the picture). Clicks on buttons in `overlay` are theirs. */
		onclick?: (x: number, y: number) => void;
		/** A drag over the picture marks an area, at `x`, `y` with size `w`, `h` (0–1 of the picture). Shift and drag moves the picture instead. */
		onarea?: (x: number, y: number, w: number, h: number) => void;
		/** Where the − / % / + buttons sit in the row under the picture: at its end (after the hint), at its start, or not shown. */
		controls?: "end" | "start" | "none";
		/** The rest of the row under the picture, in place of the hint; the row wraps, so a child with `basis-full` takes a line of its own. */
		bar?: Snippet;
		/**
		 * A canvas to inspect the picture on: it fits whole (a very tall one fits its width), zooms far in and out, moves
		 * anywhere, the wheel zooms at the pointer, and the frame is resized by its corner. `frame` then only gives its width.
		 */
		canvas?: boolean;
		/** Canvas mode: the share of the window's height the frame may take before it is resized by hand (a dialog's has less room). */
		room?: number;
	}

	let { src, alt, frame: frameClass = "h-[62vh]", class: klass = "", aspect = false, overlay, floating, onclick, onarea, controls = "end", bar, canvas = false, room = 0.78 }: Props = $props();

	let frame = $state<HTMLElement | null>(null);
	let img = $state<HTMLImageElement | null>(null);
	let fw = $state(0);
	let fh = $state(0);
	let natural = $state({ w: 0, h: 0 });
	let view = $state<ZoomView>({ scale: 1, x: 0, y: 0 });
	/** Whether the picture was zoomed or moved since it was last fitted: a resized frame then keeps the view rather than fitting again. */
	let touched = false;
	let dragging = $state(false);
	/** Pointers that are down on the frame: one drags, two pinch. */
	const pointers = new Map<number, { x: number; y: number }>();
	let pinch: { distance: number; scale: number } | null = null;
	/** Where the pointer went down, while it may still be a click. */
	let press: { id: number; x: number; y: number } | null = null;

	const box = $derived<ZoomBox>({ w: fw, h: fh, pw: natural.w, ph: natural.h, free: canvas });
	// Canvas mode: the frame's size is the person's once the corner is dragged; until then it is the picture's, within the window.
	let innerHeight = $state(800);
	let size = $state<{ w: number | null; h: number | null }>({ w: null, h: null });
	const MIN_W = 240;
	const MIN_H = 200;
	const frameHeight = $derived.by(() => {
		if (size.h) return size.h;
		const cap = Math.max(MIN_H + 120, innerHeight * room);
		if (!(natural.w > 0 && natural.h > 0 && fw > 0)) return Math.round(innerHeight * Math.min(room, 0.6));
		return Math.round(Math.min(cap, Math.max(MIN_H + 120, (fw - 32) * (natural.h / natural.w) + 32)));
	});
	let root = $state<HTMLElement | null>(null);
	let resize: { id: number; x: number; y: number; w: number; h: number } | null = null;
	function resizeDown(event: PointerEvent) {
		if (event.button !== 0 || !root) return;
		event.stopPropagation();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		resize = { id: event.pointerId, x: event.clientX, y: event.clientY, w: root.getBoundingClientRect().width, h: frameHeight };
	}
	function resizeMove(event: PointerEvent) {
		if (!resize || resize.id !== event.pointerId) return;
		size = { w: Math.max(MIN_W, Math.round(resize.w + event.clientX - resize.x)), h: Math.max(MIN_H, Math.round(resize.h + event.clientY - resize.y)) };
	}
	function resizeUp(event: PointerEvent) {
		if (resize?.id === event.pointerId) resize = null;
	}
	function resizeKey(event: KeyboardEvent) {
		const dx = event.key === "ArrowRight" ? 40 : event.key === "ArrowLeft" ? -40 : 0;
		const dy = event.key === "ArrowDown" ? 40 : event.key === "ArrowUp" ? -40 : 0;
		if (!dx && !dy) return;
		event.preventDefault();
		event.stopPropagation();
		size = { w: Math.max(MIN_W, Math.round((size.w ?? root?.getBoundingClientRect().width ?? 600) + dx)), h: Math.max(MIN_H, frameHeight + dy) };
	}
	let loaded = $state(false);
	/** The `src` the browser could not draw: the frame says so instead of staying empty. */
	let broken = $state<string | null>(null);
	const drawn = $derived(fittedSize(box));
	const can = $derived(movable(view, box));
	const moves = $derived(can.x || can.y);
	const fitted = $derived(isFitted(view, box));
	const percent = $derived(Math.round(view.scale * 100));
	/** The scale at which one picture pixel is one screen pixel. */
	const actual = $derived(drawn.w > 0 && natural.w > 0 ? natural.w / drawn.w : 1);
	const shown = $derived(canvas && natural.w > 0 ? Math.round((drawn.w * view.scale * 100) / natural.w) : percent);
	const place = $derived<ZoomPlace>({ x: view.x, y: view.y, w: drawn.w * view.scale, h: drawn.h * view.scale, fw, fh, scale: view.scale });
	const control = "grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent";

	// Another screen starts fitted.
	$effect(() => {
		void src;
		touched = false;
		// A picture from the cache may be in before this runs: its load event is gone.
		const el = untrack(() => img);
		loaded = !!el?.complete && el.naturalWidth > 0;
		natural = loaded ? { w: el!.naturalWidth, h: el!.naturalHeight } : { w: 0, h: 0 };
	});

	// The frame's size; a picture not yet looked into fits again when it changes.
	$effect(() => {
		const el = frame;
		if (!el) return;
		const observer = new ResizeObserver(() => {
			fw = el.clientWidth;
			fh = el.clientHeight;
		});
		observer.observe(el);
		return () => observer.disconnect();
	});
	$effect(() => {
		const next = box;
		view = touched ? clampView(untrack(() => view), next) : fittedView(next);
	});

	function set(next: ZoomView) {
		touched = true;
		view = next;
	}
	function fit() {
		touched = false;
		view = fittedView(box);
	}
	function zoom(scale: number, at?: { x: number; y: number }) {
		set(zoomAt(view, scale, at?.x ?? fw / 2, at?.y ?? fh / 2, box));
	}
	const within = (event: { clientX: number; clientY: number }) => {
		const rect = frame!.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	};

	function wheel(event: WheelEvent) {
		// A pinch on a trackpad arrives as a wheel with ctrlKey. A plain wheel moves the picture while it can still move that way, then scrolls the review.
		if (event.ctrlKey || event.metaKey) {
			event.preventDefault();
			zoom(view.scale * Math.exp(-event.deltaY * 0.01), within(event));
			return;
		}
		// On a canvas a mouse wheel zooms at the pointer; a trackpad's two-finger scroll moves the picture.
		if (canvas && (event.deltaMode === 1 || (event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50))) {
			event.preventDefault();
			zoom(view.scale * Math.exp(-event.deltaY * 0.0015), within(event));
			return;
		}
		const next = clampView({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY }, box);
		if (Math.abs(next.x - view.x) < 0.5 && Math.abs(next.y - view.y) < 0.5) return;
		event.preventDefault();
		set(next);
	}
	// Svelte's own `onwheel` is passive: it could not keep the page from zooming or scrolling with the picture.
	$effect(() => {
		const el = frame;
		if (!el) return;
		el.addEventListener("wheel", wheel, { passive: false });
		return () => el.removeEventListener("wheel", wheel);
	});

	/** A button or field in the overlay (a pin) keeps its own clicks. */
	const own = (event: Event) => event.target instanceof Element && !!event.target.closest("button, a, input, textarea, [contenteditable]");

	/** The area being dragged out, in the frame's pixels. */
	let band = $state<{ id: number; x0: number; y0: number; x1: number; y1: number } | null>(null);
	const bandBox = $derived(band ? { left: Math.min(band.x0, band.x1), top: Math.min(band.y0, band.y1), width: Math.abs(band.x1 - band.x0), height: Math.abs(band.y1 - band.y0) } : null);

	function down(event: PointerEvent) {
		if (event.button !== 0 || own(event)) return;
		if (onarea && event.pointerType !== "touch" && !event.shiftKey && pointers.size === 0) {
			const at = within(event);
			press = { id: event.pointerId, x: event.clientX, y: event.clientY };
			band = { id: event.pointerId, x0: at.x, y0: at.y, x1: at.x, y1: at.y };
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			frame?.setPointerCapture(event.pointerId);
			return;
		}
		press = pointers.size === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, scale: view.scale };
		}
		if (!moves && pointers.size < 2) return;
		frame?.setPointerCapture(event.pointerId);
		dragging = true;
	}
	function move(event: PointerEvent) {
		const last = pointers.get(event.pointerId);
		if (!last) return;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= CLICK_SLOP) press = null;
		if (band?.id === event.pointerId) {
			const at = within(event);
			band = { ...band, x1: at.x, y1: at.y };
			return;
		}
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			const rect = frame!.getBoundingClientRect();
			set(zoomAt(view, (pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / pinch.distance, (a!.x + b!.x) / 2 - rect.left, (a!.y + b!.y) / 2 - rect.top, box));
		} else if (dragging) {
			set(clampView({ ...view, x: view.x + event.clientX - last.x, y: view.y + event.clientY - last.y }, box));
		}
	}
	function up(event: PointerEvent) {
		const click = event.type === "pointerup" && press?.id === event.pointerId && pointers.size === 1 && Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP;
		press = null;
		if (band?.id === event.pointerId) {
			const shape = bandBox;
			band = null;
			if (!click && shape && event.type === "pointerup" && onarea && place.w > 0 && place.h > 0 && shape.width >= 8 && shape.height >= 8) {
				const clamp = (n: number) => Math.min(1, Math.max(0, n));
				const left = clamp((shape.left - place.x) / place.w);
				const top = clamp((shape.top - place.y) / place.h);
				const right = clamp((shape.left + shape.width - place.x) / place.w);
				const bottom = clamp((shape.top + shape.height - place.y) / place.h);
				if (right > left && bottom > top) onarea(left, top, right - left, bottom - top);
			}
		}
		if (click && onclick && place.w > 0 && place.h > 0) {
			const at = within(event);
			const x = (at.x - place.x) / place.w;
			const y = (at.y - place.y) / place.h;
			if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onclick(x, y);
		}
		pointers.delete(event.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) dragging = false;
	}

	function key(event: KeyboardEvent) {
		const by = (dx: number, dy: number) => set(clampView({ ...view, x: view.x + dx, y: view.y + dy }, box));
		if (event.key === "+" || event.key === "=") zoom(view.scale * STEP);
		else if (event.key === "-") zoom(view.scale / STEP);
		else if (event.key === "0") fit();
		else if (canvas && event.key === "1") zoom(actual);
		else if (can.x && event.key === "ArrowLeft") by(48, 0);
		else if (can.x && event.key === "ArrowRight") by(-48, 0);
		else if (can.y && event.key === "ArrowUp") by(0, 48);
		else if (can.y && event.key === "ArrowDown") by(0, -48);
		else return;
		event.preventDefault();
		// The board's shortcuts are not for a picture being looked at.
		event.stopPropagation();
	}
</script>

<!-- A picture to look into: it opens fitted on its shorter side and centred, so it fills the frame; the wheel or a drag moves along the rest. Zoom with the buttons, a pinch, Ctrl or ⌘ and the wheel, or a double click (when a click does not pick a spot). -->
<svelte:window bind:innerHeight />
<div bind:this={root} class={cx("relative min-w-0", klass)} style:width={canvas && size.w ? `${size.w}px` : undefined} style:max-width={canvas && size.w ? "100%" : undefined} data-zoom-image data-zoom={percent}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		bind:this={frame}
		role="img"
		aria-label="{alt}. Zoom with plus and minus, move with the arrow keys."
		tabindex="0"
		class={cx("relative block overflow-hidden rounded-control border border-line bg-bg-subtle outline-none focus-visible:shadow-selected", frameClass, dragging ? "cursor-grabbing" : onclick ? "cursor-crosshair" : moves ? "cursor-grab" : "cursor-zoom-in")}
		style:height={canvas ? `${frameHeight}px` : undefined}
		style:aspect-ratio={!canvas && aspect ? (natural.w > 0 && natural.h > 0 ? `${natural.w} / ${natural.h}` : "16 / 10") : undefined}
		style:touch-action={canvas || (can.x && can.y) ? "none" : can.y ? "pan-x" : "pan-y"}
		data-zoom-frame
		data-zoom-fitted={fitted ? "" : undefined}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		ondblclick={(event) => {
			if (onclick || own(event)) return;
			if (fitted) zoom(2, within(event));
			else fit();
		}}
		onkeydown={key}
	>
		{#if bandBox}<div class="pointer-events-none absolute z-[2] rounded-control border-2 border-dashed border-info bg-info-bg/40" style:left="{bandBox.left}px" style:top="{bandBox.top}px" style:width="{bandBox.width}px" style:height="{bandBox.height}px" data-area-band></div>{/if}
		<div
			class={cx("absolute left-0 top-0", !loaded && "invisible")}
			style:width="{drawn.w}px"
			style:height="{drawn.h}px"
			style:transform="translate({view.x}px, {view.y}px) scale({view.scale})"
			style:transform-origin="0 0"
			data-zoom-layer
		>
			<img
				bind:this={img}
				{src}
				alt=""
				draggable="false"
				class="block size-full max-w-none select-none"
				onload={() => {
					// A picture without a size of its own (an SVG with only a viewBox) fills the frame.
					loaded = true;
					if (img) natural = { w: img.naturalWidth, h: img.naturalHeight };
				}}
				onerror={() => (broken = src)}
			/>
			{#if overlay}{@render overlay(view.scale)}{/if}
		</div>
		{#if broken === src}
			<p class="absolute inset-0 flex items-center justify-center p-[16px] text-center text-body text-fg-muted" data-zoom-broken>This picture cannot be shown</p>
		{/if}
		{#if canvas}
			<button
				type="button"
				class="absolute bottom-0 right-0 z-10 size-5 cursor-nwse-resize touch-none border-none bg-transparent p-0 text-fg-muted hover:text-fg"
				aria-label="Resize the view. Drag, or use the arrow keys; double-click to reset."
				title="Drag to resize"
				data-zoom-resize
				onpointerdown={resizeDown}
				onpointermove={resizeMove}
				onpointerup={resizeUp}
				onpointercancel={resizeUp}
				onkeydown={resizeKey}
				ondblclick={() => (size = { w: null, h: null })}
			><svg viewBox="0 0 20 20" class="size-full" aria-hidden="true"><path d="M6 17 17 6M11 17l6-6M16 17l1-1" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" /></svg></button>
		{/if}
	</div>
	<!-- Under the picture, not over it: a corner of the screen being reviewed is never covered. -->
	{#if controls !== "none" || bar}
		<div class={cx("mt-1 flex min-w-0 items-center", controls === "start" ? "gap-2" : "gap-0.5", bar && "flex-wrap gap-y-1")} data-zoom-controls>
			{#if controls === "start"}{@render buttons()}{/if}
			{#if bar}{@render bar()}{:else}<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{canvas ? (onarea ? "Shift and drag to move" : "Drag to move") + ", scroll to zoom, drag the corner to resize." : moves ? "Drag or scroll to move the picture." : "Double-click or pinch to zoom."}</span>{/if}
			{#if controls === "end"}{@render buttons()}{/if}
		</div>
	{/if}
	{#if floating}{@render floating(place)}{/if}
</div>

{#snippet buttons()}
	<span class="flex flex-none items-center gap-0.5">
		<button type="button" class={control} aria-label="Zoom out" title="Zoom out (−)" disabled={view.scale <= minScale(box) + 0.001} data-zoom-out onclick={() => zoom(view.scale / STEP)}><Icon name="minus" size={16} /></button>
		<button type="button" class="h-8 min-w-12 flex-none rounded-control border-none bg-transparent px-1 text-small tabular-nums text-fg hover:bg-surface-hover disabled:hover:bg-transparent" aria-label={canvas ? `Recenter and fit the picture, now at ${shown} percent` : `Fit the picture, now at ${percent} percent`} title={canvas ? "Recenter and fit (0)" : "Fit (0)"} disabled={fitted} data-zoom-fit onclick={fit}>{shown}%</button>
		<button type="button" class={control} aria-label="Zoom in" title="Zoom in (+)" disabled={view.scale >= zoomMax(box)} data-zoom-in onclick={() => zoom(view.scale * STEP)}><Icon name="plus" size={16} /></button>
		{#if canvas}
			<button type="button" class="h-8 flex-none rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" title="Actual size (1)" aria-label="Actual size" data-zoom-actual onclick={() => zoom(actual)}>1:1</button>
		{/if}
	</span>
{/snippet}
