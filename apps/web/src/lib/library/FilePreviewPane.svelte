<script lang="ts">
	/*
	 * A file of the library, shown in the file dialog (`BlockFileDialog`): the file itself (a PDF paged, a picture, a
	 * note's text, a link, a prototype's screens).
	 */
	import type { Block } from "@yard/shared/canvas";
	import { FilePreview } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import type { LibraryState } from "./library.svelte.ts";

	interface Props {
		library: LibraryState;
		block: Block;
		fileUrl: (path: string) => string;
		/** What the block is, in a word: `PDF`, `Image`, `Note`. */
		kindLabel: string;
	}

	let { library, block, fileUrl, kindLabel }: Props = $props();

	const canvas = $derived(library.canvas);
	const path = $derived(block.type === "image" || block.type === "file" ? block.file : "");
	const preview = useFilePreview(() => ({ canvas: library.canvas, file: path && !("uploading" in block && block.uploading) ? path : null, name: "title" in block ? String(block.title) : path, mime: block.type === "file" ? block.mime : undefined, eager: true }));
	const shownKind = $derived(preview.kind === "other" && preview.text?.status === "ready" ? "text" : preview.kind);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-file-preview={block.id}>
	<div class="min-h-0 flex-1 overflow-auto bg-bg p-3" data-file-preview-body>
		{#if block.type === "image" && block.file}
			<img src={fileUrl(block.file)} alt={block.title} class="mx-auto block max-w-full rounded-control border border-line" />
		{:else if block.type === "file"}
			{#if shownKind === "other"}
				<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">There is no preview for this kind of file.</div>
			{:else}
				<div class="flex h-full min-h-[360px] flex-col"><MarkdownPictures><FilePreview kind={shownKind} name={block.title} mode="full" src={preview.src} text={preview.text} offline={canvas.offline} onretry={() => preview.retry()} /></MarkdownPictures></div>
			{/if}
		{:else if block.type === "note" || block.type === "spec"}
			<div class="rounded-panel border border-line bg-surface px-5 py-4">
				<RichEditor fragment={canvas.noteFragment(block.id)} provider={canvas.provider} user={canvas.user} editable={!library.readOnly} label={kindLabel} />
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
			<div class="grid h-full place-items-center p-6 text-center text-small text-fg-muted">{library.titleOf(block)}</div>
		{/if}
	</div>
</div>
