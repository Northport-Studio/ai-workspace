<script lang="ts" module>
	/** A numbered pin on a screen's picture, at `x`, `y` (0–1 across and down). */
	export interface ScreenPin {
		id: string;
		n: number;
		x: number;
		y: number;
	}

	/** A screen in the strip of thumbnails. */
	export interface ScreenThumb {
		id: string;
		name: string;
		src: string;
		kept: boolean;
	}
</script>

<script lang="ts">
	/*
	 * One screen of a prototype shown large: "All screens", "1 of 6", the strip of screens, arrows between them, its
	 * comment count, Kept and Open page; then the picture with its numbered pins, zoomed and moved like any `ZoomImage`;
	 * under it the zoom controls, "Add a comment" (`onadd`) and the count. Clicking the picture without dragging it asks
	 * for a pin there (`onpick`, 0–1 of the picture); clicking a pin opens it (`onpin`). The popover of the open pin (or of the new one) is
	 * `popover`, given where it should sit; on a phone the page shows it as a sheet and the strip is left out.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import ZoomImage from "./ZoomImage.svelte";
	import type { ZoomPlace } from "./zoom-view.ts";

	interface Props {
		name: string;
		src: string;
		/** 1-based place among the screens, and how many there are. */
		index: number;
		total: number;
		thumbs: ScreenThumb[];
		currentId: string;
		pins: ScreenPin[];
		/** The pin open now, or the new one being written (`id` "new"). */
		openPin?: ScreenPin | null;
		comments: number;
		commentsOpen?: boolean;
		kept: boolean;
		/** Pins can be added and Kept toggled. */
		canEdit?: boolean;
		/** The static page, opened in a new tab. */
		pageHref?: string;
		phone?: boolean;
		onall: () => void;
		onscreen: (id: string) => void;
		onpick: (x: number, y: number) => void;
		onpin: (id: string) => void;
		oncomments: () => void;
		/** "Add a comment" under the picture: the screen's comments, ready to write. */
		onadd: () => void;
		onkept: (kept: boolean) => void;
		/** The open pin's comments, placed by `style`. */
		popover?: Snippet<[string]>;
	}

	let { name, src, index, total, thumbs, currentId, pins, openPin = null, comments, commentsOpen = false, kept, canEdit = true, pageHref, phone = false, onall, onscreen, onpick, onpin, oncomments, onadd, onkept, popover }: Props = $props();

	const prev = $derived(thumbs[thumbs.findIndex((t) => t.id === currentId) - 1]);
	const next = $derived(thumbs[thumbs.findIndex((t) => t.id === currentId) + 1]);

	/**
	 * Beside the pin as it is on screen now, on the side with room; above it when it is low in the frame. A pin moved
	 * out of the frame by zooming keeps its popover at the frame's edge.
	 */
	function placed(pin: ScreenPin, at: ZoomPlace): string {
		if (!at.fw || !at.fh) return commentsPlace;
		const px = Math.min(at.fw, Math.max(0, at.x + pin.x * at.w));
		const py = Math.min(at.fh, Math.max(0, at.y + pin.y * at.h));
		const across = px > at.fw * 0.55 ? `right:${(at.fw - px + 22).toFixed(1)}px` : `left:${(px + 22).toFixed(1)}px`;
		const down = py > at.fh * 0.6 ? `top:${(py + 16).toFixed(1)}px;transform:translateY(-100%)` : `top:${Math.max(0, py - 16).toFixed(1)}px`;
		return `${across};${down}`;
	}
	const commentsPlace = "right:8px;top:8px";

	function keys(event: KeyboardEvent) {
		const target = event.target as HTMLElement;
		if (target.closest("input, textarea, [contenteditable]")) return;
		if (event.key === "ArrowLeft" && prev) onscreen(prev.id);
		else if (event.key === "ArrowRight" && next) onscreen(next.id);
	}
</script>

<svelte:window onkeydown={keys} />

<div class="flex min-w-0 flex-col gap-3" data-screen-view={currentId}>
	{#if !phone}
		<div class="flex min-w-0 flex-none items-center gap-2">
			<button type="button" class="inline-flex h-8 flex-none items-center gap-2 rounded-control border-none bg-transparent px-3 text-small font-medium text-fg hover:bg-surface-hover" data-all-screens onclick={onall}><Icon name="arrow-left" size={16} />All screens</button>
			<span class="whitespace-nowrap text-small text-fg-muted" data-screen-index>{index} of {total}</span>
			<span class="flex-1"></span>
			<span class="flex min-w-0 items-center gap-1.5 overflow-x-auto">
				{#each thumbs as thumb (thumb.id)}
					<button type="button" class="flex-none border-none bg-transparent p-0" aria-label={thumb.name} aria-current={thumb.id === currentId ? "true" : undefined} title={thumb.name} onclick={() => onscreen(thumb.id)}>
						<img src={thumb.src} alt="" class={["block h-8 w-12 rounded-control border object-cover object-left-top", thumb.id === currentId ? "border-accent-text" : "border-line opacity-60", !thumb.kept && "grayscale"]} />
					</button>
				{/each}
			</span>
			<IconButton label="Previous screen" disabled={!prev} onclick={() => prev && onscreen(prev.id)}><Icon name="chevron-left" size={16} /></IconButton>
			<IconButton label="Next screen" disabled={!next} onclick={() => next && onscreen(next.id)}><Icon name="chevron-right" size={16} /></IconButton>
			{@render actions()}
		</div>
	{/if}
	<ZoomImage
		{src}
		alt={name}
		aspect
		frame="w-full max-h-[78vh]"
		controls="start"
		onclick={canEdit ? onpick : undefined}
		overlay={pinsLayer}
		floating={popover && !phone ? floating : undefined}
		{bar}
	/>
	{#if phone}
		<div class="flex items-center gap-2">{@render actions()}</div>
	{/if}
</div>

<!-- Inside the zoomed layer: placed in percent they stay on their spot; scaled by 1 / zoom they keep their size on screen. -->
{#snippet pinsLayer(scale: number)}
	<div class="pointer-events-none absolute inset-0" data-screen-picture>
		{#each pins as pin (pin.id)}
			<button
				type="button"
				class={["pointer-events-auto absolute left-0 top-0 grid size-7 place-items-center rounded-full border-2 border-bg bg-accent p-0 text-small font-semibold text-accent-contrast shadow-overlay", openPin?.id === pin.id && "ring-2 ring-accent-text ring-offset-2 ring-offset-bg"]}
				style:left="{(pin.x * 100).toFixed(2)}%"
				style:top="{(pin.y * 100).toFixed(2)}%"
				style:transform="translate(-50%, -50%) scale({1 / scale})"
				aria-label={`Comment ${pin.n}`}
				data-pin={pin.id}
				data-pin-n={pin.n}
				onclick={() => onpin(pin.id)}>{pin.n}</button
			>
		{/each}
		{#if openPin?.id === "new"}
			<span
				class="absolute left-0 top-0 grid size-7 place-items-center rounded-full border-2 border-dashed border-accent-text bg-surface text-small font-semibold text-accent-text"
				style:left="{(openPin.x * 100).toFixed(2)}%"
				style:top="{(openPin.y * 100).toFixed(2)}%"
				style:transform="translate(-50%, -50%) scale({1 / scale})"
				data-pin-new>{openPin.n}</span
			>
		{/if}
	</div>
{/snippet}

<!-- Outside the zoomed layer, from where the pin is on screen: readable at any zoom. -->
{#snippet floating(at: ZoomPlace)}
	{#if popover && (openPin || commentsOpen)}{@render popover(openPin ? placed(openPin, at) : commentsPlace)}{/if}
{/snippet}

<!-- Under the picture, after the zoom controls. -->
{#snippet bar()}
	<!-- On a phone the count and its hint take a line of their own under the buttons. -->
	<span class={phone ? "contents" : "flex min-w-0 flex-1 items-center gap-2"} data-screen-bar>
		{#if canEdit}
			<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line bg-transparent px-2.5 text-small font-medium text-fg hover:bg-surface-hover" data-screen-add-comment onclick={onadd}><Icon name="plus" size={14} />Add a comment</button>
		{/if}
		<span class={["flex min-w-0 items-baseline gap-1 text-small text-fg-muted", phone ? "basis-full px-1" : "flex-1"]} data-screen-bar-count={comments}>
			<span class="flex-none text-fg">{comments ? `${comments} comment${comments === 1 ? "" : "s"}` : "No comments yet"}</span>
			{#if canEdit}<span class="truncate">· or {phone ? "tap" : "click"} the picture to pin one</span>{/if}
		</span>
	</span>
{/snippet}

{#snippet actions()}
	<button type="button" aria-expanded={commentsOpen} aria-label={comments ? `${comments} comment${comments === 1 ? "" : "s"} on ${name}` : `Comment on ${name}`} class={["inline-flex h-8 flex-none items-center gap-1 rounded-control border px-2 text-small font-medium", commentsOpen ? "border-accent-text bg-accent-subtle text-accent-text" : "border-line bg-transparent text-fg hover:bg-surface-hover"]} data-screen-comments-button={currentId} onclick={oncomments}><Icon name="chat" size={14} />{comments || "+"}</button>
	<button type="button" aria-pressed={kept} disabled={!canEdit} title={kept ? "Kept: click to leave it out of the next round" : "Not kept: click to keep it"} class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line bg-transparent px-2 text-small font-medium", kept ? "text-fg" : "text-fg-muted", canEdit && "hover:bg-surface-hover"]} data-screen-kept={currentId} onclick={() => onkept(!kept)}>
		{#if kept}<Icon name="check" size={14} class="text-ok-text" />Kept{:else}<Icon name="ban" size={14} />Not kept{/if}
	</button>
	{#if phone}<span class="flex-1"></span>{/if}
	{#if pageHref}<a href={pageHref} target="_blank" rel="noopener noreferrer" class="grid size-8 flex-none place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg" aria-label="Open page" title="Open page"><Icon name="external" size={16} /></a>{/if}
{/snippet}
