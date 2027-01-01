<script lang="ts" module>
	/** A numbered pin on a screen's picture, at `x`, `y` (0–1 across and down). */
	export interface ScreenPin {
		id: string;
		n: number;
		x: number;
		y: number;
		/** A dragged area: `x`, `y` is its corner and these its size. */
		w?: number;
		h?: number;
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
	 * comment count, Kept and Open page; then the picture with its numbered pins, zoomed and moved like any `ZoomImage`,
	 * with the zoom controls under it. Clicking the picture without dragging it asks for a pin there (`onpick`, 0–1 of
	 * the picture); clicking a pin opens it (`onpin`). A line over the picture says so, and a "Click to comment" label
	 * follows the pointer over it. The popover of the open pin (or of the new one) is `popover`, given where it should
	 * sit; on a phone the page shows it as a sheet and the strip is left out. Under the picture, a field for a comment
	 * on the whole screen (`draft`, `oncomment`), when `oncomment` is given.
	 */
	import type { Snippet } from "svelte";
	import { plural } from "../../src/format.ts";
	import type { PasteTextRule } from "../app/composer/pasted-text.svelte.ts";
	import Icon from "../Icon.svelte";
	import Button from "../Button.svelte";
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import Composer from "../app/Composer.svelte";
	import type { CommentAttachmentChip, CommentMention } from "../comments/comment-item.ts";
	import ScreenStrip from "./ScreenStrip.svelte";
	import ZoomImage from "./ZoomImage.svelte";
	import type { ZoomPlace } from "./zoom-view.ts";

	interface Props {
		name: string;
		src: string;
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
		/** A drag over the picture: a comment on that area. */
		onarea?: (x: number, y: number, w: number, h: number) => void;
		/** The words of the screen, selectable: selecting some is a comment on them. */
		words?: string[];
		onquote?: (quote: string) => void;
		/** In a project's Screens tab: its head says how to get around, the strip goes under the picture, and comments are the chat's. */
		embedded?: boolean;
		onpin: (id: string) => void;
		oncomments: () => void;
		onkept: (kept: boolean) => void;
		/** The open pin's comments, placed by `style`. */
		popover?: Snippet<[string]>;
		/** The comment on the whole screen being written in the field under the picture. */
		draft?: string;
		ondraft?: (text: string) => void;
		/** Saves the field under the picture. Absent: no field. */
		oncomment?: () => void;
		/** What the field under the picture has attached; with `onfiles` it attaches files, pasted, dropped or picked. */
		attachments?: CommentAttachmentChip[];
		onfiles?: (files: File[]) => void;
		/** Long pasted text becomes a file given to `onfiles` (`Composer`'s `pasteText`). */
		pasteText?: PasteTextRule | null;
		ondropdata?: (data: DataTransfer) => void;
		onremoveattachment?: (id: string) => void;
		onretryattachment?: (id: string) => void;
		attachFind?: ComposerAttachFind | null;
		/** People `@` offers. */
		mentions?: CommentMention[];
		/** "Compare with today": the picture of the page as it is today (the round's capture). Absent: no button. */
		today?: string | null;
		/** The capture is shown: beside the screen, or on a phone instead of it. */
		comparing?: boolean;
		oncompare?: () => void;
	}

	let { name, src, thumbs, currentId, pins, openPin = null, comments, commentsOpen = false, kept, canEdit = true, pageHref, phone = false, onall, onscreen, onpick, onarea, words = [], onquote, embedded = false, onpin, oncomments, onkept, popover, draft = "", ondraft, oncomment, attachments = [], onfiles, pasteText = null, ondropdata, onremoveattachment, onretryattachment, attachFind = null, mentions = [], today = null, comparing = false, oncompare }: Props = $props();
	const compared = $derived(!!today && comparing);

	/** Where the pointer is over the picture's frame, in px, for the "Click to comment" label; null: not over it, or dragging. */
	let hover = $state<{ x: number; y: number } | null>(null);

	function track(event: PointerEvent) {
		if (!canEdit || phone || event.pointerType !== "mouse") return;
		const frame = (event.currentTarget as HTMLElement).querySelector("[data-zoom-frame]");
		const box = frame?.getBoundingClientRect();
		const x = box ? event.clientX - box.left : -1;
		const y = box ? event.clientY - box.top : -1;
		hover = box && !event.buttons && x >= 0 && y >= 0 && x <= box.width && y <= box.height ? { x, y } : null;
	}

	/** Selected words in the list under the picture are what a comment is about. */
	function selected(event: MouseEvent) {
		const area = event.currentTarget as HTMLElement;
		const selection = window.getSelection();
		const quote = selection?.toString().trim();
		if (quote && selection?.anchorNode && area.contains(selection.anchorNode)) onquote?.(quote);
	}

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
	{#if !phone && !embedded}
		<ScreenStrip {thumbs} {currentId} onstep={onscreen}>
			{#snippet lead()}<button type="button" class="inline-flex h-8 flex-none items-center gap-2 rounded-(--r-2) border-none bg-transparent px-3 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" data-all-screens onclick={onall}><Icon name="arrow-left" size={16} />All screens</button>{/snippet}
			{@render actions()}
		</ScreenStrip>
	{/if}
	{#if canEdit}
		<p class="m-0 flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-screen-pin-hint>
			<Icon name="pin" size={14} class="flex-none text-accent-text" />
			<span class="min-w-0">{phone ? "Tap anywhere on the screen to pin a comment to that spot." : onarea ? "Click a spot or drag over an area to comment." : "Click anywhere on the screen to pin a comment to that spot."}{#if words.length && onquote}{" "}Select text below to comment on the words.{/if}</span>
		</p>
	{/if}
	{#if compared && today && phone}
		<!-- A phone has no room for both: today's page instead of the screen, until Compare is pressed again. -->
		<div class="flex min-w-0 flex-col gap-2" data-screen-today>
			<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Today, as the page is now</span>
			<ZoomImage src={today} alt="{name} today" canvas frame="w-full" controls="start" />
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class={["min-w-0", compared && !phone && "grid grid-cols-2 gap-3", compared && phone && "hidden"]} onpointermove={track} onpointerleave={() => (hover = null)}>
		{#if compared && today && !phone}
			<div class="flex min-w-0 flex-col gap-2" data-screen-today>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Today</span>
				<ZoomImage src={today} alt="{name} today" canvas frame="w-full" controls="none" />
			</div>
		{/if}
		{#if compared && !phone}<div class="flex min-w-0 flex-col gap-2"><span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">This round</span>{@render picture()}</div>{:else}{@render picture()}{/if}
	</div>
	{#snippet picture()}
		<ZoomImage
			{src}
			alt={name}
			canvas
			frame="w-full"
			controls="start"
			onclick={canEdit ? onpick : undefined}
			onarea={canEdit && !phone ? onarea : undefined}
			overlay={pinsLayer}
			{floating}
		/>
	{/snippet}
	{#if !phone && embedded}
		<ScreenStrip {thumbs} {currentId} onstep={onscreen}>{@render actions()}</ScreenStrip>
	{/if}
	{#if phone}
		<div class="flex items-center gap-2">{@render actions()}</div>
	{/if}
	{#if words.length && onquote && canEdit}
		<details class="min-w-0 rounded-(--r-3) border border-line" data-screen-words={words.length}>
			<summary class="cursor-pointer px-3 py-2 text-(length:--text-sm)/(--lh) font-medium">The words on this screen</summary>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="flex flex-col gap-1 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) select-text" onmouseup={selected} data-screen-words-list>
				{#each words as word, i (i)}<p class="m-0">{word}</p>{/each}
			</div>
		</details>
	{/if}
	{#if canEdit && oncomment && !embedded}
		{@const ready = (!!draft.trim() || attachments.length > 0) && !attachments.some((a) => !!a.error || (a.progress !== undefined && a.progress < 1))}
		<div class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3" role="form" aria-label="Comment on {name}" data-screen-comment-box={currentId}>
			<Composer variant="comment"
				label="Comment on this screen"
				value={draft}
				rows={phone ? 3 : 2}
				placeholder="What should change on {name}?"
				canSend={ready}
				oninput={(value) => ondraft?.(value)}
				onsend={() => ready && oncomment()}
				{attachments}
				{onfiles}
				{pasteText}
				{ondropdata}
				{onremoveattachment}
				{onretryattachment}
				{attachFind}
				people={mentions}
			>
				{#snippet actions()}
					<div class={["flex min-w-0 gap-2", phone ? "flex-col" : "flex-wrap items-center"]}>
						<span class="min-w-0 flex-[1_1_16rem] text-(length:--text-sm)/(--lh) text-(--text-2)">For the whole screen. To point at one spot, click it on the screen above.</span>
						<div class="ml-auto flex flex-none items-center gap-2">
							{#if comments}<Button variant="secondary" size={phone ? "lg" : "md"} onclick={oncomments}>{comments === 1 ? "Show 1 comment" : `Show ${comments} comments`}</Button>{/if}
							<Button variant="primary" size={phone ? "lg" : "md"} disabled={!ready} onclick={() => oncomment()}>Comment</Button>
						</div>
					</div>
				{/snippet}
			</Composer>
		</div>
	{/if}
</div>

<!-- Inside the zoomed layer: placed in percent they stay on their spot; scaled by 1 / zoom they keep their size on screen. -->
{#snippet pinsLayer(scale: number)}
	<div class="pointer-events-none absolute inset-0" data-screen-picture>
		{#each pins as pin (pin.id)}
			{#if pin.w && pin.h}
				<span class="absolute rounded-(--r-2) border-2 border-dashed border-info bg-info-bg/30" style:left="{(pin.x * 100).toFixed(2)}%" style:top="{(pin.y * 100).toFixed(2)}%" style:width="{(pin.w * 100).toFixed(2)}%" style:height="{(pin.h * 100).toFixed(2)}%" data-area={pin.id}></span>
			{/if}
			<button
				type="button"
				class={["pointer-events-auto absolute left-0 top-0 grid size-7 place-items-center rounded-full border-2 border-bg bg-accent p-0 text-(length:--text-sm)/(--lh) font-semibold text-accent-contrast shadow-overlay", openPin?.id === pin.id && "ring-2 ring-accent-text ring-offset-2 ring-offset-bg"]}
				style:left="{(pin.x * 100).toFixed(2)}%"
				style:top="{(pin.y * 100).toFixed(2)}%"
				style:transform="translate(-50%, -50%) scale({1 / scale})"
				data-pin-area={pin.w ? "" : undefined}
				aria-label={`Comment ${pin.n}`}
				data-pin={pin.id}
				data-pin-n={pin.n}
				onclick={() => onpin(pin.id)}>{pin.n}</button
			>
		{/each}
		{#if openPin?.id === "new" && openPin.w && openPin.h}
			<span class="absolute rounded-(--r-2) border-2 border-dashed border-info bg-info-bg/30" style:left="{(openPin.x * 100).toFixed(2)}%" style:top="{(openPin.y * 100).toFixed(2)}%" style:width="{(openPin.w * 100).toFixed(2)}%" style:height="{(openPin.h * 100).toFixed(2)}%" data-area-new></span>
		{/if}
		{#if openPin?.id === "new"}
			<span
				class="absolute left-0 top-0 grid size-7 place-items-center rounded-full border-2 border-dashed border-accent-text bg-(--panel) text-(length:--text-sm)/(--lh) font-semibold text-accent-text"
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
	{#if hover && !openPin}
		<span class="pointer-events-none absolute z-10 inline-flex items-center gap-1 whitespace-nowrap rounded-(--r-2) bg-accent px-2 py-1 text-(length:--text-sm)/(--lh) font-medium text-accent-contrast shadow-overlay" style={`left:${hover.x + 14}px;top:${hover.y + 14}px`} data-screen-pin-cursor><Icon name="message-circle" size={12} />Click to comment</span>
	{/if}
	{#if popover && !phone && (openPin || commentsOpen)}{@render popover(openPin ? placed(openPin, at) : commentsPlace)}{/if}
{/snippet}

{#snippet actions()}
	<button type="button" aria-expanded={commentsOpen} aria-label={comments ? `${plural(comments, "comment")} on ${name}` : `Comment on ${name}`} class={["inline-flex h-8 flex-none items-center gap-1 rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh) font-medium", commentsOpen ? "border-accent-text bg-(--accent-soft) text-accent-text" : "border-line bg-transparent text-fg hover:bg-(--hover)"]} data-screen-comments-button={currentId} onclick={oncomments}><Icon name="message-square" size={14} />{comments || "+"}</button>
	<button type="button" aria-pressed={kept} disabled={!canEdit} title={kept ? "Kept: click to leave it out of the next round" : "Not kept: click to keep it"} class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium", kept ? "text-fg" : "text-(--text-2)", canEdit && "hover:bg-(--hover)"]} data-screen-kept={currentId} onclick={() => onkept(!kept)}>
		{#if kept}<Icon name="check" size={14} class="text-ok-text" />Kept{:else}<Icon name="ban" size={14} />Not kept{/if}
	</button>
	{#if today && oncompare}
		<button type="button" aria-pressed={comparing} class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh) font-medium", comparing ? "border-accent-text bg-(--accent-soft) text-accent-text" : "border-line bg-transparent text-fg hover:bg-(--hover)"]} data-screen-compare={comparing ? "on" : "off"} onclick={oncompare}><Icon name="eye" size={14} />{phone && comparing ? "Back to the screen" : "Compare with today"}</button>
	{/if}
	{#if phone}<span class="flex-1"></span>{/if}
	{#if pageHref}<a href={pageHref} target="_blank" rel="noopener noreferrer" class="grid size-8 flex-none place-items-center rounded-(--r-2) text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Open page" title="Open page"><Icon name="external-link" size={16} /></a>{/if}
{/snippet}
