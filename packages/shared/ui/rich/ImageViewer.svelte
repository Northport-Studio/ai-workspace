<script lang="ts" module>
	export interface ViewerImage {
		src?: string;
		alt?: string;
		name: string;
	}
	export type ViewerFit = "contain" | "cover" | "actual";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { viewerKey, zoomLabel, zoomStep } from "./keys.ts";

	interface Props {
		/** The set to page through. Leave out and pass `src` + `name` for one file. */
		images?: ViewerImage[];
		index?: number;
		/** One image: its address. No address draws a placeholder with the name. */
		src?: string;
		/** One image: the alt text and the placeholder label. */
		name?: string;
		/** 1 = 100%. */
		zoom?: number;
		fit?: ViewerFit;
		/** Before/after slider in place of the image. */
		compare?: { before: ViewerImage; after: ViewerImage };
		/** Full-screen lightbox on a scrim, with a bar, nav and filmstrip. Off: an inline region. */
		lightbox?: boolean;
		loading?: boolean;
		onIndex?: (i: number) => void;
		onZoom?: (z: number) => void;
		onFit?: (fit: ViewerFit) => void;
		onClose?: () => void;
		/** Info panel at the right of the lightbox. */
		side?: Snippet<[ViewerImage]>;
		/** Extra buttons in the lightbox bar. */
		actions?: Snippet;
		class?: string;
	}

	let {
		images,
		index = 0,
		src,
		name = "",
		zoom = 1,
		fit = "contain",
		compare,
		lightbox = false,
		loading = false,
		onIndex,
		onZoom,
		onFit,
		onClose,
		side,
		actions,
		class: klass = "",
	}: Props = $props();

	const list = $derived<ViewerImage[]>(images ?? [{ src, name, alt: name }]);
	const at = $derived(Math.max(0, Math.min(index, list.length - 1)));
	const image = $derived(list[at] ?? { name });

	let natural = $state(0); // ui-state: the image's own width, so 100% never overflows the room
	let room = $state(0); // ui-state: measured width of the view
	let split = $state(50); // ui-state: where the compare slider sits, in percent
	let drag = $state<{ x: number; y: number; left: number; top: number } | null>(null); // ui-state: a pan drag in flight
	let view = $state<HTMLElement | null>(null); // ui-state: the scroller, for pan

	const base = $derived(natural && room ? Math.min(natural, Math.max(120, room - 48)) : 0);
	const width = $derived(fit === "actual" ? natural || 520 : base ? Math.round(base * zoom) : 0);

	function key(e: KeyboardEvent) {
		if (e.target instanceof HTMLInputElement) return;
		const a = viewerKey(e.key, at, list.length, zoom);
		if (!a) return;
		e.preventDefault();
		if (a.kind === "index") onIndex?.(a.index);
		else if (a.kind === "zoom") onZoom?.(a.zoom);
		else if (a.kind === "fit") {
			onFit?.(a.fit);
			onZoom?.(1);
		} else if (a.kind === "close") onClose?.();
	}

	function down(e: PointerEvent) {
		if (!view || zoom <= 1 || e.button !== 0) return;
		drag = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (!drag || !view) return;
		view.scrollLeft = drag.left - (e.clientX - drag.x);
		view.scrollTop = drag.top - (e.clientY - drag.y);
	}

	function slide(e: PointerEvent) {
		if (e.type === "pointerdown") (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		else if (!(e.buttons & 1)) return;
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		split = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
	}
	function slideKey(e: KeyboardEvent) {
		const by = e.key === "ArrowLeft" ? -5 : e.key === "ArrowRight" ? 5 : 0;
		if (!by) return;
		e.preventDefault();
		e.stopPropagation();
		split = Math.max(0, Math.min(100, split + by));
	}
</script>

{#snippet picture(img: ViewerImage)}
	{#if img.src}
		<img
			src={img.src}
			alt={img.alt ?? img.name}
			class="block max-w-none flex-none rounded-(--r-1)"
			style:width={width ? `${width}px` : undefined}
			style:max-width={width ? undefined : "100%"}
			style:object-fit={fit === "cover" ? "cover" : undefined}
			onload={(e) => (natural = (e.currentTarget as HTMLImageElement).naturalWidth)}
		/>
	{:else}
		<div
			class="flex flex-none items-center justify-center rounded-(--r-1) bg-(--sunken) font-mono text-(length:--text-sm)/(--lh) text-(--text-3)"
			style="width:{Math.round(520 * zoom)}px;height:{Math.round(360 * zoom)}px"
		>
			{img.name}
		</div>
	{/if}
{/snippet}

{#snippet stage()}
	{#if loading}
		<Icon name="loader-circle" size={20} class="p-i m-auto animate-spin text-(--text-3)" />
	{:else if compare}
		<div
			class="p-compare m-auto w-full max-w-[860px] select-none"
			style="--v:{split}%"
			onpointerdown={slide}
			onpointermove={slide}
			role="presentation"
		>
			{@render picture(compare.before)}
			<div class="after">{@render picture(compare.after)}</div>
			<span class="p-compare-label l">{compare.before.name}</span>
			<span class="p-compare-label r">{compare.after.name}</span>
			<div
				class="p-compare-handle"
				role="slider"
				tabindex="0"
				aria-label="Before and after"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.round(split)}
				onkeydown={slideKey}
			></div>
		</div>
	{:else}
		<div class="m-auto">{@render picture(image)}</div>
	{/if}
{/snippet}

{#snippet zoomer()}
	{#if onZoom}
		<div class="p-imgzoom" role="group" aria-label="Zoom">
			<button type="button" class="p-ib" aria-label="Zoom out" onclick={() => onZoom?.(zoomStep(zoom, -1))}><Icon name="minus" size={14} class="p-i" /></button>
			<button type="button" class="p-ib v" title="Fit (0)" onclick={() => (onFit?.("contain"), onZoom?.(1))}>{zoomLabel(zoom)}</button>
			<button type="button" class="p-ib" aria-label="Zoom in" onclick={() => onZoom?.(zoomStep(zoom, 1))}><Icon name="plus" size={14} class="p-i" /></button>
		</div>
	{/if}
{/snippet}

{#if lightbox}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div class="p-scrim p-lightbox is-open {klass}" data-open role="dialog" aria-modal="true" aria-label={image.name} tabindex="-1" onkeydown={key}>
		<div class="p-lb" style:grid-template-columns={side ? undefined : "minmax(0, 1fr)"}>
			<div class="p-lb-stage">
				<div class="p-lb-bar">
					<span class="p-lb-title">{image.name}</span>
					{#if list.length > 1}<span class="p-c3">{at + 1} / {list.length}</span>{/if}
					<span class="flex-1"></span>
					{@render zoomer()}
					{@render actions?.()}
					{#if onClose}
						<button type="button" class="p-ib" aria-label="Close" onclick={() => onClose?.()}><Icon name="x" size={16} class="p-i" /></button>
					{/if}
				</div>
				<div
					class="p-lb-view overflow-auto"
					class:cursor-grab={zoom > 1}
					bind:this={view}
					bind:clientWidth={room}
					onpointerdown={down}
					onpointermove={move}
					onpointerup={() => (drag = null)}
					role="presentation"
				>
					{@render stage()}
					{#if list.length > 1}
						<button type="button" class="p-ib p-lb-nav prev" aria-label="Previous" disabled={at === 0} onclick={() => onIndex?.(at - 1)}>
							<Icon name="chevron-left" size={18} class="p-i" />
						</button>
						<button type="button" class="p-ib p-lb-nav next" aria-label="Next" disabled={at === list.length - 1} onclick={() => onIndex?.(at + 1)}>
							<Icon name="chevron-right" size={18} class="p-i" />
						</button>
					{/if}
				</div>
				<div class="p-filmstrip" role="tablist" aria-label="Images">
					{#each list as img, i (i)}
						<button type="button" role="tab" aria-selected={i === at} aria-current={i === at} aria-label={img.name} onclick={() => onIndex?.(i)}>
							{#if img.src}
								<img src={img.src} alt="" class="absolute inset-0 size-full object-cover" />
							{:else}
								<span class="absolute inset-0 bg-(--media-bg)"></span>
							{/if}
						</button>
					{/each}
				</div>
			</div>
			{#if side}
				<aside class="p-lb-side"><div class="p-lb-side-body">{@render side(image)}</div></aside>
			{/if}
		</div>
	</div>
{:else}
	<!-- Focusable so the keyboard can scroll and zoom it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		role="region"
		aria-label={image.name}
		tabindex="0"
		class="relative flex min-h-0 flex-1 overflow-auto bg-(--bg) p-6 {klass}"
		class:cursor-grab={zoom > 1}
		bind:this={view}
		bind:clientWidth={room}
		onkeydown={key}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={() => (drag = null)}
	>
		{@render stage()}
		{#if onZoom}
			<div class="sticky right-2 bottom-2 self-end">{@render zoomer()}</div>
		{/if}
	</div>
{/if}
