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
	import Modal from "../Modal.svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import TextArea from "../TextArea.svelte";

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
	const step = (by: number) => count > 1 && onindex((at + by + count) % count);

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
				{#if count > 1}<span class="flex-none text-small text-fg-muted tabular-nums" data-lightbox-position>{at + 1} of {count}</span>{/if}
				{#if image.href}
					<span class="flex-none" data-lightbox-open><Button size="sm" variant="ghost" href={image.href} onclick={() => onopen?.(at)}>Open in Files</Button></span>
				{/if}
				<IconButton label="Close" variant="bare" onclick={onclose}><Icon name="close" size={20} /></IconButton>
			</div>

			<!-- Focus starts on the picture, so ← and → step at once and no button wears a ring. -->
			<div class="relative flex min-h-[200px] flex-1 items-center justify-center bg-bg-subtle p-3 outline-none max-sm:min-h-0" tabindex="-1" data-autofocus>
				<img src={image.src} alt={image.name} class="block max-h-[min(64vh,720px)] max-w-full rounded-control object-contain max-sm:max-h-[50vh]" data-lightbox-image />
				{#if count > 1}
					<span class="absolute left-2 top-1/2 -translate-y-1/2"><IconButton label="Previous image" shortcut="←" class="bg-surface" onclick={() => step(-1)}><Icon name="chevron-left" size={20} /></IconButton></span>
					<span class="absolute right-2 top-1/2 -translate-y-1/2"><IconButton label="Next image" shortcut="→" class="bg-surface" onclick={() => step(1)}><Icon name="chevron-right" size={20} /></IconButton></span>
				{/if}
			</div>

			{#if count > 1}
				<div class="flex flex-none gap-1.5 overflow-x-auto border-t border-line px-3 py-2" role="group" aria-label="Images">
					{#each images as thumb, i (i)}
						<button
							type="button"
							class={["size-14 flex-none cursor-pointer overflow-hidden rounded-control border bg-surface p-0", i === at ? "border-accent-text outline outline-1 outline-accent-text" : "border-line opacity-70 hover:opacity-100"]}
							aria-label="{thumb.name}{thumb.referenced ? ', referenced' : ''}"
							aria-current={i === at ? "true" : undefined}
							onclick={() => onindex(i)}
						>
							<img src={thumb.src} alt="" loading="lazy" class="block size-full object-cover" />
						</button>
					{/each}
				</div>
			{/if}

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
