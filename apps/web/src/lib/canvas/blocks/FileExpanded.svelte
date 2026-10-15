<script lang="ts">
	/* A file block opened up: its whole preview (as much as was read), with a way to download it. */
	import type { BlockOf } from "@yard/shared/canvas";
	import { Button, FilePreview } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { formatBytes, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"file">;
	}

	let { canvas, block }: Props = $props();

	const preview = useFilePreview(() => ({ canvas, file: block.file && !block.uploading ? block.file : null, name: block.title, mime: block.mime, eager: true }));
	const shown = $derived(preview.kind === "other" && preview.text?.status === "ready" ? "text" : preview.kind);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-file-expanded={shown}>
	{#if shown === "other"}
		<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-bg p-6 text-center">
			<span class="max-w-[560px] break-words text-h3 font-semibold">{block.title}</span>
			<span class="text-small text-fg-muted">{formatBytes(block.size)}{#if block.mime}, <span class="font-mono">{block.mime}</span>{/if}</span>
			<span class="max-w-[420px] text-body text-fg-muted">There is no preview for this kind of file.</span>
			<Button variant="secondary" size="md" disabled={!block.file || block.uploading} onclick={() => canvas.download(block)}>Download</Button>
		</div>
	{:else}
		<MarkdownPictures><FilePreview kind={shown} name={block.title} mode="full" src={preview.src} text={preview.text} offline={canvas.offline} onretry={() => preview.retry()} /></MarkdownPictures>
		<div class="flex flex-none items-center gap-2.5 border-t border-line bg-surface px-[14px] py-2 text-small text-fg-muted">
			<span class="min-w-0 flex-1 truncate"><span class="font-mono">{block.file}</span>{block.size !== undefined ? `, ${formatBytes(block.size)}` : ""}</span>
			<Button variant="ghost" size="sm" disabled={!block.file || block.uploading} onclick={() => canvas.download(block)}>Download</Button>
		</div>
	{/if}
</div>
