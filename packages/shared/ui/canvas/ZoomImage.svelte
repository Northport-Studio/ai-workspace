<script lang="ts" module>
	export const ZOOM_MAX = 8;
	const STEP = 1.5;

	/** Where the picture sits in its frame: `scale` 1 fills the frame's width; `x` and `y` move it, in frame pixels. */
	export interface ZoomView {
		scale: number;
		x: number;
		y: number;
	}

	/** Keeps the picture over its frame (`w` by `h`): never smaller than the frame, never dragged off it. */
	export function clampView(view: ZoomView, w: number, h: number): ZoomView {
		const scale = Math.min(ZOOM_MAX, Math.max(1, view.scale));
		return { scale, x: Math.min(0, Math.max(w - w * scale, view.x)), y: Math.min(0, Math.max(h - h * scale, view.y)) };
	}

	/** Zooms to `scale` so that the point (`px`, `py`) of the frame stays where it is. */
	export function zoomAt(view: ZoomView, scale: number, px: number, py: number, w: number, h: number): ZoomView {
		const next = Math.min(ZOOM_MAX, Math.max(1, scale));
		const ratio = next / view.scale;
		return clampView({ scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, w, h);
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		src: string;
		alt: string;
		/** Classes of the picture at its fitted size (its height limit). */
		fit?: string;
		class?: string;
	}

	let { src, alt, fit = "", class: klass = "" }: Props = $props();

	let frame = $state<HTMLElement | null>(null);
	let view = $state<ZoomView>({ scale: 1, x: 0, y: 0 });
	let dragging = $state(false);
	/** Pointers that are down on the frame: one drags, two pinch. */
	const pointers = new Map<number, { x: number; y: number }>();
	let pinch: { distance: number; scale: number } | null = null;

	const zoomed = $derived(view.scale > 1.001);
	const percent = $derived(Math.round(view.scale * 100));
	const size = () => ({ w: frame?.clientWidth ?? 0, h: frame?.clientHeight ?? 0 });
	const control = "grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent";

	// Another screen starts fitted.
	$effect(() => {
		void src;
		view = { scale: 1, x: 0, y: 0 };
	});

	function zoom(scale: number, at?: { x: number; y: number }) {
		const { w, h } = size();
		view = zoomAt(view, scale, at?.x ?? w / 2, at?.y ?? h / 2, w, h);
	}
	const within = (event: { clientX: number; clientY: number }) => {
		const box = frame!.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	};

	function wheel(event: WheelEvent) {
		// A pinch on a trackpad arrives as a wheel with ctrlKey. A plain wheel scrolls the review, unless the picture is zoomed: then it moves it.
		if (event.ctrlKey || event.metaKey) {
			event.preventDefault();
			zoom(view.scale * Math.exp(-event.deltaY * 0.01), within(event));
		} else if (zoomed) {
			event.preventDefault();
			const { w, h } = size();
			view = clampView({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY }, w, h);
		}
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
		if (!zoomed && pointers.size < 2) return;
		frame?.setPointerCapture(event.pointerId);
		dragging = true;
	}
	function move(event: PointerEvent) {
		const last = pointers.get(event.pointerId);
		if (!last) return;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		const { w, h } = size();
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			const box = frame!.getBoundingClientRect();
			view = zoomAt(view, (pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / pinch.distance, (a!.x + b!.x) / 2 - box.left, (a!.y + b!.y) / 2 - box.top, w, h);
		} else if (dragging) {
			view = clampView({ ...view, x: view.x + event.clientX - last.x, y: view.y + event.clientY - last.y }, w, h);
		}
	}
	function up(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) dragging = false;
	}

	function key(event: KeyboardEvent) {
		const { w, h } = size();
		const by = (dx: number, dy: number) => (view = clampView({ ...view, x: view.x + dx, y: view.y + dy }, w, h));
		if (event.key === "+" || event.key === "=") zoom(view.scale * STEP);
		else if (event.key === "-") zoom(view.scale / STEP);
		else if (event.key === "0") zoom(1);
		else if (zoomed && event.key === "ArrowLeft") by(48, 0);
		else if (zoomed && event.key === "ArrowRight") by(-48, 0);
		else if (zoomed && event.key === "ArrowUp") by(0, 48);
		else if (zoomed && event.key === "ArrowDown") by(0, -48);
		else return;
		event.preventDefault();
		// The board's shortcuts are not for a picture being looked at.
		event.stopPropagation();
	}
</script>

<!-- A picture to look into: zoom with the buttons, a pinch, Ctrl or ⌘ and the wheel, or a double click; drag it once it is zoomed. -->
<div class={cx("min-w-0", klass)} data-zoom-image data-zoom={percent}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		bind:this={frame}
		role="img"
		aria-label="{alt}. Zoom with plus and minus, move with the arrow keys."
		tabindex="0"
		class={cx("block overflow-hidden rounded-control border border-line bg-bg-subtle outline-none focus-visible:shadow-selected", zoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in")}
		style:touch-action={zoomed ? "none" : "pan-y"}
		data-zoom-frame
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		ondblclick={(event) => zoom(zoomed ? 1 : 2, within(event))}
		onkeydown={key}
	>
		<img {src} alt="" draggable="false" class={cx("block w-full select-none", fit)} style:transform="translate({view.x}px, {view.y}px) scale({view.scale})" style:transform-origin="0 0" />
	</div>
	<!-- Under the picture, not over it: a corner of the screen being reviewed is never covered. -->
	<div class="mt-1 flex min-w-0 items-center gap-0.5" data-zoom-controls>
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{zoomed ? "Drag to move the picture." : "Double-click or pinch to zoom."}</span>
		<button type="button" class={control} aria-label="Zoom out" title="Zoom out (−)" disabled={!zoomed} data-zoom-out onclick={() => zoom(view.scale / STEP)}><Icon name="minus" size={16} /></button>
		<button type="button" class="h-8 min-w-12 flex-none rounded-control border-none bg-transparent px-1 text-small tabular-nums text-fg hover:bg-surface-hover disabled:hover:bg-transparent" aria-label="Fit the picture, now at {percent} percent" title="Fit (0)" disabled={!zoomed} data-zoom-fit onclick={() => zoom(1)}>{percent}%</button>
		<button type="button" class={control} aria-label="Zoom in" title="Zoom in (+)" disabled={view.scale >= ZOOM_MAX} data-zoom-in onclick={() => zoom(view.scale * STEP)}><Icon name="plus" size={16} /></button>
	</div>
</div>
