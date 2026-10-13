<script lang="ts">
	/*
	 * A file opened from the side nav, a doc, Uploads or a chat, shown in the main pane over the page it was opened
	 * on, with the way back to that page. The chats beside it do not change. On a phone it is full screen.
	 */
	import { Icon } from "@yard/shared/ui";
	import type { BoardState } from "./board.svelte.ts";
	import FilePreviewPane from "./FilePreviewPane.svelte";

	interface Props {
		board: BoardState;
		fileUrl: (path: string) => string;
		me: string;
		/** What "back" returns to: the doc's title, "Uploads", a prototype's title. */
		back: string;
		oninsert: (blockId: string) => void;
	}

	let { board, fileUrl, me, back, oninsert }: Props = $props();

	const block = $derived(board.shown ? board.canvas.byId.get(board.shown) : undefined);
</script>

<section class="absolute inset-0 z-20 flex min-h-0 flex-col bg-bg" aria-label={block ? board.titleOf(block) : "File"} data-file-main={board.shown ?? ""}>
	<div class="flex h-12 flex-none items-center gap-2 border-b border-line px-2" data-file-main-bar data-tap-region>
		<button type="button" class="inline-flex h-11 min-w-0 items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-body text-fg-muted hover:bg-surface-hover hover:text-fg" data-file-back onclick={() => board.closeFile()}>
			<Icon name="arrow-left" size={16} class="flex-none" /><span class="truncate">{back}</span>
		</button>
		<span class="text-fg-muted" aria-hidden="true">/</span>
		<span class="min-w-0 flex-1 truncate text-body font-medium">{block ? board.titleOf(block) : "File"}</span>
	</div>
	{#if block}
		<FilePreviewPane {board} {block} {fileUrl} {me} oninsert={() => oninsert(block.id)} />
	{:else}
		<p class="m-0 p-4 text-small text-fg-muted">This file is not on the board any more.</p>
	{/if}
</section>
