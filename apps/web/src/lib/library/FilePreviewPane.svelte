<script lang="ts">
	/*
	 * A block shown whole: in the library's file dialog (`BlockFileDialog`) and in a file block opened up on a canvas
	 * (`ExpandOverlay`). The file itself (a PDF paged, a picture to zoom into, text, a note's text, a link, a prototype's
	 * screens). With `ondownload`, a footer says where the file is and how big, with Download; a file without a preview
	 * then says so with its size and Download.
	 */
	import type { Block } from "@yard/shared/canvas";
	import { localImageSrc } from "#lib/files/local-image.svelte.ts";
	import { fragmentToMarkdown } from "@yard/shared/doc";
	import { Button, ExportMenu, FilePreview, ZoomImage } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import { exportNote, printMarkdown, readWholeFile } from "#lib/files/export-markdown.ts";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { workspaceUrlFor } from "#lib/files/preview-kind.ts";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { formatBytes } from "@yard/shared";
	import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: Block;
		fileUrl: (path: string) => string;
		/** What the block is, in a word: `PDF`, `Image`, `Note`. */
		kindLabel: string;
		/** A note's text cannot be changed here. */
		readOnly?: boolean;
		/** What a block without a preview is called. */
		title?: string;
		/** The download footer: where the file is, its size, and Download. */
		ondownload?: () => void;
	}

	let { canvas, block, fileUrl, kindLabel, readOnly = false, title = "", ondownload }: Props = $props();

	const path = $derived(block.type === "image" || block.type === "file" ? block.file : "");
	const uploading = $derived("uploading" in block && !!block.uploading);
	const preview = useFilePreview(() => ({ canvas, file: path && !uploading ? path : null, name: "title" in block ? String(block.title) : path, mime: block.type === "file" ? block.mime : undefined, eager: true }));
	const shownKind = $derived(preview.kind === "other" && preview.text?.status === "ready" ? "text" : preview.kind);
	/** A Markdown file or a note can be exported as `.md` or PDF. */
	const blockTitle = $derived("title" in block && block.title ? String(block.title) : path || kindLabel);
	const markdownText = $derived(shownKind === "markdown" && preview.text?.status === "ready" ? preview.text : null);
	const note = $derived(block.type === "note" || block.type === "spec");
	function exportAs(as: "markdown" | "pdf") {
		if (note) return exportNote(fragmentToMarkdown(canvas.noteFragment(block.id)), blockTitle, as);
		// The file itself is the Markdown: Download saves all of it, the preview may hold only its head.
		if (as === "markdown") ondownload?.();
		else if (markdownText) void printWhole(markdownText);
	}
	/** The PDF holds the whole file: a preview cut at 64 KB is read again in full; if that fails, it prints what is shown. */
	async function printWhole(shown: NonNullable<typeof markdownText>) {
		const url = path ? canvas.host.fileUrl(path) : null;
		const whole = shown.truncated && url ? await readWholeFile(url).catch(() => null) : null;
		await printMarkdown(whole === null || !url ? (shown.html ?? "") : renderMarkdown(whole, { workspaceUrl: workspaceUrlFor(url) }), blockTitle);
	}
	const size = $derived(block.type === "file" || block.type === "image" ? (block as { size?: number }).size : undefined);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-file-preview={block.id} data-file-expanded={block.type === "file" ? shownKind : undefined}>
	{#if block.type === "file" && shownKind === "other" && ondownload}
		<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-bg p-6 text-center">
			<span class="max-w-[560px] break-words text-h3 font-semibold">{block.title}</span>
			<span class="text-small text-fg-muted">{formatBytes(block.size, "—")}{#if block.mime}, <span class="font-mono">{block.mime}</span>{/if}</span>
			<span class="max-w-[420px] text-body text-fg-muted">There is no preview for this kind of file.</span>
			<Button variant="secondary" size="md" disabled={!block.file || uploading} onclick={ondownload}>Download</Button>
		</div>
	{:else}
		<div class="min-h-0 flex-1 overflow-auto bg-bg p-3" data-file-preview-body>
			{#if block.type === "image" && block.file}
				<!-- In Yard for desktop the picture is read from this computer's runner first: shown once its address is known. -->
				{@const src = localImageSrc(fileUrl(block.file))}
				{#if src}<ZoomImage {src} alt={block.title} canvas frame="w-full" controls="start" />{/if}
			{:else if block.type === "file"}
				{#if shownKind === "other"}
					<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">There is no preview for this kind of file.</div>
				{:else}
					<div class="flex h-full min-h-[360px] flex-col"><MarkdownPictures><FilePreview kind={shownKind} name={block.title} mode="full" src={preview.src} text={preview.text} offline={canvas.offline} onretry={() => preview.retry()} /></MarkdownPictures></div>
				{/if}
			{:else if block.type === "note" || block.type === "spec"}
				<div class="rounded-panel border border-line bg-surface px-5 py-4">
					{#if LoadedEditor}<LoadedEditor fragment={canvas.noteFragment(block.id)} provider={canvas.provider} user={canvas.user} editable={!readOnly} label={kindLabel} />{/if}
				</div>
			{:else if block.type === "link"}
				<div class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4">
					<span class="text-body font-semibold">{block.title}</span>
					{#if block.description}<span class="text-small text-fg-muted">{block.description}</span>{/if}
					<a class="text-small text-accent-text" href={block.url} target="_blank" rel="noopener noreferrer">{block.url}</a>
				</div>
			{:else if block.type === "prototype"}
				<div class="grid grid-cols-2 gap-2">
					{#each block.screens as screen (screen.id)}
						<figure class="m-0 flex flex-col gap-1"><img src={fileUrl(screen.image)} alt="" class="w-full rounded-control border border-line" /><figcaption class="text-small text-fg-muted">{screen.name}</figcaption></figure>
					{/each}
				</div>
			{:else}
				<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">{title}</div>
			{/if}
		</div>
		{#if ondownload && path}
			<div class="flex flex-none items-center gap-2.5 border-t border-line bg-surface px-[14px] py-2 text-small text-fg-muted" data-file-download>
				<span class="min-w-0 flex-1 truncate"><span class="font-mono">{path}</span>{size !== undefined ? `, ${formatBytes(size)}` : ""}</span>
				{#if markdownText}<ExportMenu onmarkdown={() => exportAs("markdown")} onpdf={() => exportAs("pdf")} />{/if}
				<Button variant="ghost" size="sm" disabled={uploading} onclick={ondownload}>Download</Button>
			</div>
		{:else if note}
			<div class="flex flex-none items-center justify-end gap-2.5 border-t border-line bg-surface px-[14px] py-2" data-note-export>
				<ExportMenu onmarkdown={() => exportAs("markdown")} onpdf={() => exportAs("pdf")} />
			</div>
		{/if}
	{/if}
</div>
