<script lang="ts" module>
	/** How a screen's picture is fitted in the preview. */
	export type PreviewFit = "width" | "whole" | "actual";

	/** A numbered pin on the picture, at `x`, `y` (0–1 across and down). */
	export interface PreviewPin {
		id: string;
		n: number;
		x: number;
		y: number;
	}

	/** A dashed outline of what a round changed, 0–1 of the picture, numbered as the change log is. */
	export interface PreviewArea {
		n: number;
		x: number;
		y: number;
		w: number;
		h: number;
	}
</script>

<script lang="ts">
	/*
	 * One screen's picture in the review. "Fit width" shows it at most at its own width and lets a tall one scroll inside
	 * the preview, with a "Whole screen" strip beside it that marks the visible part and where the pins are; "Whole
	 * screen" fits all of it; "100%" shows it at its own size. Clicking the picture asks for a pin there (`onpick`); the
	 * pins and the new one (`pending`) are drawn over it, and `areas` as dashed numbered outlines.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		src: string;
		alt: string;
		fit?: PreviewFit;
		pins?: PreviewPin[];
		/** The pin of the comment being written. */
		pending?: { x: number; y: number } | null;
		areas?: PreviewArea[];
		/** A click on the picture, 0–1 across and down. Without it the picture is only looked at. */
		onpick?: (x: number, y: number) => void;
		onpin?: (id: string) => void;
		/** The pin to scroll to (a comment was pressed). */
		focus?: string | null;
		/** The picture's own size, once it has loaded. */
		onsize?: (size: { w: number; h: number }) => void;
		/** Leaves out the strip of a tall screen (the side-by-side halves). */
		strip?: boolean;
		class?: string;
	}

	let { src, alt, fit = "width", pins = [], pending = null, areas = [], onpick, onpin, focus = null, onsize, strip = true, class: klass = "" }: Props = $props();

	let natural = $state<{ w: number; h: number } | null>(null);
	let box = $state<HTMLElement | null>(null);
	let boxW = $state(0);
	let boxH = $state(0);
	let top = $state(0);
	let shownH = $state(0);

	$effect(() => {
		void src;
		natural = null;
	});

	function loaded(event: Event) {
		const img = event.currentTarget as HTMLImageElement;
		natural = { w: img.naturalWidth, h: img.naturalHeight };
		onsize?.(natural);
	}

	/** The picture's width on screen. */
	const width = $derived.by(() => {
		if (!natural || !boxW) return undefined;
		if (fit === "actual") return natural.w;
		if (fit === "whole") return Math.min(natural.w, boxW, boxH ? (boxH * natural.w) / natural.h : natural.w);
		return Math.min(natural.w, boxW);
	});
	/** Taller than the preview at this fit: it scrolls, and the strip says where. */
	const tall = $derived(fit === "width" && !!natural && !!width && !!boxH && (width * natural.h) / natural.w > boxH + 4);

	function pick(event: MouseEvent) {
		if (!onpick) return;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		onpick(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)));
	}

	function jump(event: MouseEvent) {
		if (!box) return;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const at = (event.clientY - rect.top) / rect.height;
		box.scrollTo({ top: Math.max(0, at * box.scrollHeight - box.clientHeight / 2), behavior: "smooth" });
	}

	$effect(() => {
		const pin = pins.find((p) => p.id === focus);
		if (!pin || !box) return;
		box.scrollTo({ top: Math.max(0, pin.y * box.scrollHeight - box.clientHeight / 2), behavior: "smooth" });
	});

	const pinClass = "absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full rounded-bl-none border-2 text-small font-bold shadow-md";
</script>

<div class={cx("flex min-h-0 min-w-0 flex-1 gap-3", klass)} data-prototype-preview={fit}>
	<div
		bind:this={box}
		bind:clientWidth={boxW}
		bind:clientHeight={boxH}
		onscroll={() => box && ((top = box.scrollTop), (shownH = box.scrollHeight))}
		class={cx("relative min-h-0 min-w-0 flex-1", fit === "whole" ? "overflow-hidden" : fit === "actual" ? "overflow-auto" : "overflow-y-auto overflow-x-hidden")}
	>
		<div class={cx("relative", fit === "actual" ? "w-max" : "mx-auto")} style:width={width ? `${width}px` : undefined}>
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<img {src} {alt} draggable="false" class={cx("block w-full rounded-control border border-line bg-bg-subtle shadow-md", onpick && "cursor-crosshair")} onload={loaded} onclick={pick} />
			{#each areas as area (area.n)}
				<span class="pointer-events-none absolute rounded-control border-2 border-dashed border-warn bg-warn-bg/40" style:left="{area.x * 100}%" style:top="{area.y * 100}%" style:width="{area.w * 100}%" style:height="{area.h * 100}%" data-prototype-area={area.n}>
					<span class="absolute -left-2.5 -top-2.5 grid size-6 place-items-center rounded-control bg-warn text-small font-bold text-fg">{area.n}</span>
				</span>
			{/each}
			{#each pins as pin (pin.id)}
				<button type="button" class={cx(pinClass, "border-surface bg-info text-accent-contrast", focus === pin.id && "outline outline-2 outline-focus")} style:left="{pin.x * 100}%" style:top="{pin.y * 100}%" aria-label="Comment {pin.n}" data-prototype-pin={pin.n} onclick={() => onpin?.(pin.id)}>{pin.n}</button>
			{/each}
			{#if pending}
				<span class={cx(pinClass, "border-dashed border-accent bg-surface text-accent-text")} style:left="{pending.x * 100}%" style:top="{pending.y * 100}%" data-prototype-pin-new><Icon name="plus" size={14} /></span>
			{/if}
		</div>
	</div>
	{#if tall && strip && natural}
		<div class="flex w-[92px] flex-none flex-col gap-1.5" data-prototype-strip>
			<span class="text-small font-semibold text-fg-muted">Whole screen</span>
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="relative w-full cursor-pointer overflow-hidden rounded-control border border-line bg-bg-subtle" onclick={jump} title="Show this part">
				<img {src} alt="" draggable="false" class="block w-full" />
				{#if shownH || box}
					{@const total = shownH || box?.scrollHeight || 1}
					<span class="pointer-events-none absolute inset-x-0 border-2 border-accent bg-accent/10" style:top="{(top / total) * 100}%" style:height="{((box?.clientHeight ?? 0) / total) * 100}%"></span>
				{/if}
				{#each pins as pin (pin.id)}
					<span class="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-info" style:left="{pin.x * 100}%" style:top="{pin.y * 100}%"></span>
				{/each}
			</div>
			{#if pins.length}<span class="text-small text-fg-muted">{pins.length} {pins.length === 1 ? "comment" : "comments"} on it</span>{/if}
		</div>
	{/if}
</div>
