<!--
	The stage a prototype's screen is looked at on: the screen's picture, its page in a sandboxed frame (it may run its
	scripts but never reaches Yard: no same origin, no referrer), or a video with the browser's own controls, with the
	comments' pins and areas on it. Drag to move it, wheel or pinch to zoom at the pointer, double-click for its own size
	and back. In Comment mode a press places a comment and a drag marks an area; the wheel, two fingers, the middle
	button, or Space and a drag still move it. Stateless: `StageView` holds where the screen sits.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import { EmptyState, Spinner } from "@yard/shared/ui";
	import type { ProtoNote } from "./proto-review.svelte.ts";
	import type { StageArea, StageView } from "./stage-view.svelte.ts";
	import type { Shown } from "./viewer.svelte.ts";

	interface Props {
		shown: Shown | null;
		view: StageView;
		/** The item picked is still being read: the one before it stays on the stage. */
		waiting?: boolean;
		commenting?: boolean;
		/** Space is held: a drag moves the screen in Comment mode too. */
		moving?: boolean;
		pins?: readonly ProtoNote[];
		focused?: string | null;
		/** The place a comment is being written for. */
		pending?: StageArea | null;
		onplace?: (area: StageArea) => void;
		onpin?: (threadId: string) => void;
		/** The box the comment being placed is written in. */
		composer?: Snippet;
	}

	let { shown, view, waiting = false, commenting = false, moving = false, pins = [], focused = null, pending = null, onplace, onpin, composer }: Props = $props();

	/** How far a pointer may move and still be a press. */
	const SLOP = 4;
	const COMPOSER = { w: 300, h: 150 };

	let frame = $state<HTMLElement | null>(null); // ui-state: the stage's element, to measure
	let dragging = $state(false); // ui-state: the pointer is moving the screen
	// ui-state: the area being dragged out, in the stage's pixels
	let band = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const pointers = new Map<number, { x: number; y: number }>();
	let press: { id: number; x: number; y: number; moved: boolean } | null = null;
	let pinch: { distance: number; zoom: number } | null = null;

	const place = $derived(view.place);
	const at = (e: { clientX: number; clientY: number }) => {
		const box = frame!.getBoundingClientRect();
		return { x: e.clientX - box.left, y: e.clientY - box.top };
	};
	/** A pin, the comment's box, a video's controls: theirs, not the stage's. */
	const own = (e: Event) => e.target instanceof Element && !!e.target.closest("button, a, input, textarea, video, audio, [data-proto-place]");

	$effect(() => {
		const el = frame;
		if (!el) return;
		const size = new ResizeObserver(() => view.setFrame(el.clientWidth, el.clientHeight));
		size.observe(el);
		// Svelte's own `onwheel` is passive: it could not keep the page from scrolling or zooming with the screen.
		el.addEventListener("wheel", wheel, { passive: false });
		return () => {
			size.disconnect();
			el.removeEventListener("wheel", wheel);
		};
	});

	function wheel(e: WheelEvent) {
		if (e.target instanceof Element && e.target.closest("[data-proto-place]")) return;
		e.preventDefault();
		const p = at(e);
		// A trackpad's pinch comes as a wheel with Control; its two fingers, in small or sideways steps, move the screen.
		if (e.ctrlKey || e.metaKey) return view.zoomBy(Math.exp(-e.deltaY * 0.01), p.x, p.y);
		const mouse = e.deltaMode === 1 || (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
		if (mouse && !e.shiftKey) return view.zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), p.x, p.y);
		if (e.shiftKey && !e.deltaX) view.panBy(-e.deltaY, 0);
		else view.panBy(-e.deltaX, -e.deltaY);
	}

	function down(e: PointerEvent) {
		if ((e.button !== 0 && e.button !== 1) || own(e) || !shown) return;
		if (e.button === 1) e.preventDefault();
		const p = at(e);
		pointers.set(e.pointerId, p);
		frame?.setPointerCapture(e.pointerId);
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()] as [typeof p, typeof p];
			pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.zoom };
			press = null;
			band = null;
			return;
		}
		press = { id: e.pointerId, x: p.x, y: p.y, moved: false };
		if (commenting && !moving && e.button === 0) band = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
		else dragging = true;
	}

	function move(e: PointerEvent) {
		const last = pointers.get(e.pointerId);
		if (!last) return;
		const p = at(e);
		pointers.set(e.pointerId, p);
		if (press && Math.hypot(p.x - press.x, p.y - press.y) >= SLOP) press.moved = true;
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()] as [typeof p, typeof p];
			view.panBy((p.x - last.x) / 2, (p.y - last.y) / 2);
			view.zoomTo((pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance, (a.x + b.x) / 2, (a.y + b.y) / 2);
		} else if (band) band = { ...band, x1: p.x, y1: p.y };
		else if (dragging && press?.moved) view.panBy(p.x - last.x, p.y - last.y);
	}

	function up(e: PointerEvent) {
		if (!pointers.delete(e.pointerId)) return;
		if (band && press && e.type === "pointerup") {
			const area = view.areaOf(band.x0, band.y0, band.x1, band.y1, press.moved);
			if (area) onplace?.(area);
		}
		band = null;
		press = null;
		pinch = null;
		dragging = false;
	}

	/** An area (or point) of the screen, in the stage's pixels. */
	const boxOf = (a: StageArea) => ({ x: place.x + a.x * place.w, y: place.y + a.y * place.h, w: (a.w ?? 0) * place.w, h: (a.h ?? 0) * place.h });
	const box = (b: { x: number; y: number; w: number; h: number }) => `left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w.toFixed(1)}px;height:${b.h.toFixed(1)}px`;
	/** A pin's tip is at its bottom left corner. */
	const tip = (b: { x: number; y: number }) => `left:${b.x.toFixed(1)}px;top:${(b.y - 22).toFixed(1)}px`;
	/** The comment's box: beside what it is about, inside the stage. */
	const beside = (b: { x: number; y: number; w: number; h: number }) => {
		const { w, h } = view.box;
		const right = b.x + b.w + 14;
		const x = right + COMPOSER.w < w ? right : b.x - COMPOSER.w - 14 > 0 ? b.x - COMPOSER.w - 14 : Math.max(8, w - COMPOSER.w - 8);
		return `left:${Math.min(x, Math.max(8, w - COMPOSER.w - 8)).toFixed(1)}px;top:${Math.min(Math.max(8, b.y), Math.max(8, h - COMPOSER.h - 8)).toFixed(1)}px;width:min(${COMPOSER.w}px, calc(100% - 16px))`;
	};
	const bandBox = $derived(band ? { x: Math.min(band.x0, band.x1), y: Math.min(band.y0, band.y1), w: Math.abs(band.x1 - band.x0), h: Math.abs(band.y1 - band.y0) } : null);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	bind:this={frame}
	class={["stage", { commenting: commenting && !moving, moving: dragging, still: commenting || moving }]}
	role="group"
	aria-label={shown?.name ?? "Screen"}
	aria-busy={waiting}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	ondblclick={(e) => {
		if (commenting || own(e)) return;
		const p = at(e);
		view.toggle(p.x, p.y);
	}}
	data-proto-stage={shown?.id ?? ""}
	data-round={shown?.round}
	data-commenting={commenting || undefined}
>
	{#if !shown}
		<div class="note"><Spinner size="sm" /></div>
	{:else if shown.kind === "none"}
		<div class="note"><EmptyState size="page" title="Nothing to show" icon="image">{shown.note}</EmptyState></div>
	{:else if shown.kind === "audio"}
		<div class="note"><audio src={shown.url} controls></audio></div>
	{:else if shown.kind === "video"}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video class="screen" style={box(place)} src={shown.url} controls playsinline></video>
	{:else if shown.kind === "page"}
		<div class="screen page" style="left:{place.x}px;top:{place.y}px;width:{shown.w}px;height:{shown.h}px;transform:scale({view.zoom})">
			<iframe title={shown.name} sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc={shown.html} data-proto-frame></iframe>
		</div>
	{:else}
		<img class="screen" style={box(place)} src={shown.url} alt={shown.name} draggable="false" decoding="sync" data-proto-picture />
	{/if}

	{#if shown}
		{#each pins as pin (pin.thread.id)}
			{@const b = boxOf(pin.area!)}
			{#if b.w}<span class="area" class:on={focused === pin.thread.id} style={box(b)} data-proto-area={pin.thread.id}></span>{/if}
			<button type="button" class="p-pin" class:on={focused === pin.thread.id} class:resolved={pin.thread.resolved} style={tip(b)} title={pin.text} aria-label="Comment {pin.n}: {pin.text}" onclick={() => onpin?.(pin.thread.id)} data-proto-pin={pin.n}>{pin.n}</button>
		{/each}
	{/if}
	{#if bandBox && bandBox.w + bandBox.h > SLOP}<span class="area on" style={box(bandBox)} data-proto-band></span>{/if}
	{#if pending}
		{@const b = boxOf(pending)}
		{#if b.w}<span class="area on" style={box(b)}></span>{:else}<span class="p-pin on" style={tip(b)}></span>{/if}
		<div class="place p-card" style={beside(b)} data-proto-place>{@render composer?.()}</div>
	{/if}
</div>

<style>
	.stage {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		background: var(--sunken);
		cursor: grab;
		touch-action: none;
		user-select: none;
	}
	.stage.moving {
		cursor: grabbing;
	}
	.stage.commenting {
		cursor: crosshair;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.screen {
		position: absolute;
		max-width: none;
		background: var(--raised);
		box-shadow: 0 0 0 1px var(--line), var(--shadow-1);
	}
	.page {
		transform-origin: 0 0;
	}
	.page iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
		background: var(--white);
	}
	/* Marking or moving over a page or a video: the pointer is the stage's. */
	.still iframe,
	.still video {
		pointer-events: none;
	}
	.stage.commenting::after {
		content: "";
		position: absolute;
		inset: 0;
		box-shadow: inset 0 0 0 2px var(--accent);
		pointer-events: none;
	}
	.note {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 16px;
	}
	.area {
		position: absolute;
		border: 2px solid var(--accent);
		border-radius: var(--r-1);
		background: color-mix(in srgb, var(--accent) 10%, transparent);
		pointer-events: none;
	}
	.area:not(.on) {
		opacity: 0.6;
	}
	.p-pin {
		border: 0;
		padding: 0;
		cursor: pointer;
	}
	.p-pin.resolved {
		background: var(--text-3);
	}
	.p-pin.on {
		z-index: 1;
		box-shadow: 0 0 0 2px var(--white), 0 0 0 4px var(--accent);
	}
	.place {
		position: absolute;
		z-index: 2;
		padding: 8px;
		cursor: auto;
		user-select: text;
		box-shadow: var(--shadow-2);
	}
</style>
