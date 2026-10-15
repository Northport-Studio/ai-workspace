<script lang="ts" module>
	/** One picture of the set. */
	export interface LightboxImage {
		/** Where the picture loads from. */
		src: string;
		/** The file's name: `today.png`. */
		name: string;
		/** Where it is: `uploads/` or `~/atlas-bulk/prototypes/bulk/round-1/shots`. */
		location?: string;
		/** Where the file opens in the app (Files), when it is known. */
		href?: string;
		/** Already referenced in the message being written. */
		referenced?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * Pictures looked at large, the way a prototype shows its screens (`PrototypeScreenView`) without the pins: the
	 * strip of thumbnails with "2 of 5" and the arrows over the picture, and the picture on a canvas to zoom into, move
	 * and see at 1:1. Under it, when the caller gives them, the chat's own actions: reference the picture in the message
	 * being written, or comment on it there.
	 */
	import Modal from "../Modal.svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import TextArea from "../TextArea.svelte";
	import ScreenStrip from "../canvas/ScreenStrip.svelte";
	import ZoomImage from "../canvas/ZoomImage.svelte";

	interface Props {
		images: LightboxImage[];
		/** The picture shown. */
		index: number;
		/** The comment being written on the picture shown. */
		comment: string;
		/** A line under the comment field: what happened to the last comment ("Added to your message"). */
		note?: string;
		/** ← and → (and the arrows and thumbnails) step to another picture. */
		onindex: (index: number) => void;
		/** Escape, the scrim or the close button. */
		onclose: () => void;
		/** "Open in Files" was followed (the router opens it). */
		onopen?: (index: number) => void;
		/** Puts the picture in the next message, as an attached file. Without it there is no button. */
		onreference?: (index: number) => void;
		oncommentinput?: (value: string) => void;
		/** Puts the comment on the picture in the next message. Without it there is no comment field. */
		oncomment?: (index: number) => void;
	}

	let { images, index, comment, note, onindex, onclose, onopen, onreference, oncommentinput, oncomment }: Props = $props();

	const count = $derived(images.length);
	const at = $derived(Math.min(Math.max(index, 0), Math.max(count - 1, 0)));
	const image = $derived(images[at]);
	const step = (by: number) => at + by >= 0 && at + by < count && onindex(at + by);
	const thumbs = $derived(images.map((thumb, i) => ({ id: String(i), name: thumb.referenced ? `${thumb.name}, referenced` : thumb.name, src: thumb.src })));

	function onkeydown(event: KeyboardEvent): void {
		if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
		// The arrows move the caret while a comment is written.
		if (event.target instanceof HTMLElement && event.target.closest("textarea, input, [contenteditable='true']")) return;
		if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
			event.preventDefault();
			step(event.key === "ArrowLeft" ? -1 : 1);
		}
	}

	function commentKeys(event: KeyboardEvent): void {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && comment.trim()) {
			event.preventDefault();
			oncomment?.(at);
		}
	}
</script>

<svelte:window {onkeydown} />

{#if image}
	<Modal width={1120} label="Image {at + 1} of {count}: {image.name}" sheet {onclose} data-image-lightbox="">
		<div class="flex min-h-0 flex-1 flex-col">
			<div class="flex flex-none items-center gap-2 border-b border-line py-2 pl-4 pr-2">
				<Icon name="image" size={16} class="flex-none text-fg-muted" />
				<div class="flex min-w-0 flex-1 flex-col">
					<span class="truncate font-mono text-small text-fg" data-lightbox-name>{image.name}</span>
					{#if image.location}<span class="truncate font-mono text-small text-fg-muted" title={image.location}>{image.location}</span>{/if}
				</div>
				{#if image.href}
					<span class="flex-none" data-lightbox-open><Button size="sm" variant="ghost" href={image.href} onclick={() => onopen?.(at)}>Open in Files</Button></span>
				{/if}
				<IconButton label="Close" variant="bare" onclick={onclose}><Icon name="close" size={20} /></IconButton>
			</div>

			<!-- Focus starts on the picture, so ← and → step at once and no button wears a ring. -->
			<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 outline-none max-sm:p-3" tabindex="-1" data-autofocus>
				{#if count > 1}<ScreenStrip {thumbs} currentId={String(at)} noun="image" onstep={(id) => onindex(Number(id))} />{/if}
				<div class="min-w-0" data-lightbox-image>
					<ZoomImage src={image.src} alt={image.name} canvas room={oncomment ? 0.48 : 0.62} frame="w-full" controls="start" />
				</div>
			</div>

			{#if onreference || oncomment}
				<div class="flex flex-none flex-col gap-2 border-t border-line p-3">
					{#if oncomment}
						<TextArea value={comment} rows={2} label="Comment on {image.name}" placeholder="What should change here…" oninput={(value) => oncommentinput?.(value)} onkeydown={commentKeys} />
					{/if}
					<div class="flex flex-wrap items-center gap-2">
						{#if note}<span class="min-w-0 flex-1 text-small text-fg-muted" role="status" data-lightbox-note>{note}</span>{:else}<span class="flex-1"></span>{/if}
						{#if onreference}
							<span data-lightbox-reference>
								<Button size="sm" variant="ghost" disabled={image.referenced} onclick={() => onreference(at)}>
									{#if image.referenced}<Icon name="check" size={16} />Referenced{:else}<Icon name="paperclip" size={16} />Reference in message{/if}
								</Button>
							</span>
						{/if}
						{#if oncomment}
							<span data-lightbox-comment><Button size="sm" variant="primary" disabled={!comment.trim()} title="Adds the comment and the image to your message (⌘↵)" onclick={() => oncomment(at)}><Icon name="comment" size={16} />Add comment</Button></span>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</Modal>
{/if}
