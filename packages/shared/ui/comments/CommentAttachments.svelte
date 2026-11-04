<script lang="ts">
	/* The chips of a comment, saved or being written: links once saved; progress, Retry and remove while a draft. */
	import ResourceChip from "../resource/ResourceChip.svelte";
	import type { CommentAttachmentChip } from "./comment-item.ts";

	interface Props {
		items: CommentAttachmentChip[];
		onremove?: (id: string) => void;
		onretry?: (id: string) => void;
	}

	let { items, onremove, onretry }: Props = $props();
</script>

<ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Attached" data-comment-attachments>
	{#each items as item (item.id)}
		{@const uploading = item.progress !== undefined && item.progress < 1 && !item.error}
		<li class="flex max-w-full">
			<ResourceChip
				size="sm"
				label={item.label}
				icon={item.icon}
				thumb={item.thumb}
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
