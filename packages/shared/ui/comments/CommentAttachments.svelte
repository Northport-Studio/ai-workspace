<script lang="ts">
	/*
	 * The chips of a comment, saved or being written: links once saved; progress, Retry and remove while a draft. A
	 * picture of a draft shows as its tile (the composer's), which opens it large.
	 */
	import ResourceChip from "../resource/ResourceChip.svelte";
	import AttachmentTile from "../app/composer/AttachmentTile.svelte";
	import ImageLightbox from "../app/ImageLightbox.svelte";
	import type { CommentAttachmentChip } from "./comment-item.ts";

	interface Props {
		items: CommentAttachmentChip[];
		onremove?: (id: string) => void;
		onretry?: (id: string) => void;
	}

	let { items, onremove, onretry }: Props = $props();

	/** Pictures the browser could not draw: they stay chips. */
	let broken = $state<Record<string, true>>({});
	let open = $state<string | null>(null);

	const tiles = $derived(items.filter((item) => item.thumb && !broken[item.id]));
	const at = $derived(open ? tiles.findIndex((item) => item.id === open) : -1);
</script>

<ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Attached" data-comment-attachments>
	{#each tiles as item (item.id)}
		<li class="flex">
			<AttachmentTile
				size="sm"
				name={item.label}
				thumb={item.thumb!}
				progress={item.progress}
				error={item.error}
				onopen={() => (open = item.id)}
				onremove={onremove ? () => onremove(item.id) : undefined}
				onretry={item.error && onretry ? () => onretry(item.id) : undefined}
				onbroken={() => (broken = { ...broken, [item.id]: true })}
				data-comment-attachment={item.label}
			/>
		</li>
	{/each}
	{#each items.filter((item) => !item.thumb || broken[item.id]) as item (item.id)}
		{@const uploading = item.progress !== undefined && item.progress < 1 && !item.error}
		<li class="flex max-w-full">
			<ResourceChip
				size="sm"
				label={item.label}
				icon={item.icon}
				href={onremove ? undefined : item.href}
				title={item.error ?? item.label}
				state={item.error ? "failed" : "default"}
				progress={item.progress}
				removable={!!onremove}
				onremove={() => onremove?.(item.id)}
				onretry={onretry ? () => onretry(item.id) : undefined}
				data-comment-attachment={item.label}
				data-attachment-state={item.error ? "failed" : uploading ? "uploading" : "ready"}
			/>
		</li>
	{/each}
</ul>

{#if at >= 0}
	<ImageLightbox images={tiles.map((item) => ({ src: item.thumb!, name: item.label, location: "Not sent yet" }))} index={at} comment="" onindex={(index) => (open = tiles[index]?.id ?? null)} onclose={() => (open = null)} />
{/if}
