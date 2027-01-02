<script lang="ts">
	import { Button, EmptyState } from "@yard/shared/ui";
	import FilePreview, { type FilePreviewText } from "@yard/shared/ui/canvas/FilePreview.svelte";
	import type { ModelFormat } from "#lib/model/model-file.ts";
	import ModelPreview from "#lib/model/ModelPreview.svelte";
	import NotebookView from "#lib/research/examples/NotebookView.svelte";
	import TableView from "#lib/research/examples/TableView.svelte";
	import type { ViewerKind } from "./viewer.svelte.ts";

	/**
	 * One file over the whole page: rendered Markdown, highlighted code, text, a table, a notebook, a picture, video,
	 * sound, a PDF or a 3D model; for anything else its name, its size and Download. HTML and SVG are read as code:
	 * nothing in a file runs here. Stateless: `FileViewerState` hands its fields down.
	 */
	let {
		name,
		kind,
		src,
		text,
		model = null,
		blank = false,
		missing = false,
		about = "",
		limit,
		folderHref,
		ondownload,
		onretry,
	}: {
		name: string;
		kind: ViewerKind;
		src?: string;
		text?: FilePreviewText;
		model?: ModelFormat | null;
		/** There is nothing to draw it with. */
		blank?: boolean;
		missing?: boolean;
		/** "Archive · 12 MB", under the name of a file that is not drawn. */
		about?: string;
		/** How much of a text file is read, for the line that says there is more. */
		limit: string;
		folderHref: string;
		ondownload: () => void;
		onretry: () => void;
	} = $props();

	let height = $state(0); // ui-state: the room there is, for a table or a model
	const ready = $derived(text?.status === "ready");
</script>

<section class="viewer" aria-label={name} data-files-viewer={kind} data-viewer-state={blank ? "blank" : missing ? "missing" : (text?.status ?? (src ? "ready" : "loading"))} bind:clientHeight={height}>
	{#if missing}
		<EmptyState size="page" title="This file is not there any more" icon="file">
			It was renamed, moved or deleted since.
			{#snippet action()}<Button href={folderHref}>Open its folder</Button>{/snippet}
		</EmptyState>
	{:else if blank}
		<EmptyState size="page" title={name} icon="file">
			{about ? `${about}. ` : ""}There is no preview for this kind of file.
			{#snippet action()}<Button variant="primary" icon="download" onclick={ondownload}>Download</Button>{/snippet}
		</EmptyState>
	{:else if ready && text && !text.text && !text.html}
		<EmptyState size="page" title="This file is empty" icon="file">{name} has nothing in it yet.</EmptyState>
	{:else if kind === "model" && model && src}
		<div class="fill"><ModelPreview {src} format={model} {name} open height={Math.max(240, height - 32)} /></div>
	{:else if kind === "table" && ready && text}
		<div class="fill"><TableView {name} text={text.text} truncated={text.truncated} height={Math.max(240, height - 120)} first="table" /></div>
	{:else if kind === "notebook" && ready && text}
		<div class="fill"><NotebookView {name} text={text.text} truncated={text.truncated} /></div>
	{:else}
		<FilePreview kind={kind === "table" || kind === "notebook" ? "text" : kind === "model" ? "other" : kind} {name} mode="full" {src} {text} {limit} {onretry} />
	{/if}
</section>

<style>
	.viewer {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		min-width: 0;
	}
	.fill {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 16px;
	}
</style>
