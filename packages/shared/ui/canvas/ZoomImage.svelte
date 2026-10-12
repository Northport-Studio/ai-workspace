<script lang="ts">
	import { untrack } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { clampView, fittedSize, fittedView, isFitted, minScale, movable, ZOOM_MAX, zoomAt, type ZoomBox, type ZoomView } from "./zoom-view.ts";

	const STEP = 1.5;

	interface Props {
		src: string;
		alt: string;
		/** Classes of the frame, its height above all: the picture opens fitted on its shorter side within it. */
		frame?: string;
		class?: string;
	}

	let { src, alt, frame: frameClass = "h-[62vh]", class: klass = "" }: Props = $props();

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

	const box = $derived<ZoomBox>({ w: fw, h: fh, pw: natural.w, ph: natural.h });
	let loaded = $state(false);
	const drawn = $derived(fittedSize(box));
	const can = $derived(movable(view, box));
	const moves = $derived(can.x || can.y);
	const fitted = $derived(isFitted(view, box));
	const percent = $derived(Math.round(view.scale * 100));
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

	function down(event: PointerEvent) {
		if (event.button !== 0) return;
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
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			const rect = frame!.getBoundingClientRect();
			set(zoomAt(view, (pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / pinch.distance, (a!.x + b!.x) / 2 - rect.left, (a!.y + b!.y) / 2 - rect.top, box));
		} else if (dragging) {
			set(clampView({ ...view, x: view.x + event.clientX - last.x, y: view.y + event.clientY - last.y }, box));
		}
	}
	function up(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) dragging = false;
	}

	function key(event: KeyboardEvent) {
		const by = (dx: number, dy: number) => set(clampView({ ...view, x: view.x + dx, y: view.y + dy }, box));
		if (event.key === "+" || event.key === "=") zoom(view.scale * STEP);
		else if (event.key === "-") zoom(view.scale / STEP);
		else if (event.key === "0") fit();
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

<!-- A picture to look into: it opens fitted on its shorter side and centred, so it fills the frame; the wheel or a drag moves along the rest. Zoom with the buttons, a pinch, Ctrl or ⌘ and the wheel, or a double click. -->
<div class={cx("min-w-0", klass)} data-zoom-image data-zoom={percent}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		bind:this={frame}
		role="img"
		aria-label="{alt}. Zoom with plus and minus, move with the arrow keys."
		tabindex="0"
		class={cx("relative block overflow-hidden rounded-control border border-line bg-bg-subtle outline-none focus-visible:shadow-selected", frameClass, moves ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in")}
		style:touch-action={can.x && can.y ? "none" : can.y ? "pan-x" : "pan-y"}
		data-zoom-frame
		data-zoom-fitted={fitted ? "" : undefined}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		ondblclick={(event) => (fitted ? zoom(2, within(event)) : fit())}
		onkeydown={key}
	>
		<img
			bind:this={img}
			{src}
			alt=""
			draggable="false"
			class={cx("absolute left-0 top-0 block max-w-none select-none", !loaded && "invisible")}
			style:width="{drawn.w}px"
			style:height="{drawn.h}px"
			style:transform="translate({view.x}px, {view.y}px) scale({view.scale})"
			style:transform-origin="0 0"
			onload={() => {
				// A picture without a size of its own (an SVG with only a viewBox) fills the frame.
				loaded = true;
				if (img) natural = { w: img.naturalWidth, h: img.naturalHeight };
			}}
		/>
	</div>
	<!-- Under the picture, not over it: a corner of the screen being reviewed is never covered. -->
	<div class="mt-1 flex min-w-0 items-center gap-0.5" data-zoom-controls>
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{moves ? "Drag or scroll to move the picture." : "Double-click or pinch to zoom."}</span>
		<button type="button" class={control} aria-label="Zoom out" title="Zoom out (−)" disabled={view.scale <= minScale(box) + 0.001} data-zoom-out onclick={() => zoom(view.scale / STEP)}><Icon name="minus" size={16} /></button>
		<button type="button" class="h-8 min-w-12 flex-none rounded-control border-none bg-transparent px-1 text-small tabular-nums text-fg hover:bg-surface-hover disabled:hover:bg-transparent" aria-label="Fit the picture, now at {percent} percent" title="Fit (0)" disabled={fitted} data-zoom-fit onclick={fit}>{percent}%</button>
		<button type="button" class={control} aria-label="Zoom in" title="Zoom in (+)" disabled={view.scale >= ZOOM_MAX} data-zoom-in onclick={() => zoom(view.scale * STEP)}><Icon name="plus" size={16} /></button>
	</div>
</div>
