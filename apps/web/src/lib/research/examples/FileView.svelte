<script lang="ts">
	/*
	 * One file of an example, drawn by what it is (viewer-choice.ts `fileFormat`): a model in the viewport, a page in
	 * the locked frame, a picture (an SVG only as an image, never as markup), video, audio, a PDF, Markdown, code or
	 * text in the Files previews, a CSV/TSV as a table with a chart, JSON as a tree, a notebook as its saved cells; a
	 * mod's viewer when one says it draws the file; else its name with Open and Download.
	 *
	 * Stateless: the viewer reads the file (its text, or a URL the browser can load) and hands it in.
	 */
	import type { Snippet } from "svelte";
	import { formatBytes } from "@yard/shared";
	import { inlineFrameFile } from "@yard/shared/view";
	import { EmptyState, FilePreview, Icon, ViewFrame, type FilePreviewText } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { highlightLines } from "#lib/code/highlight.ts";
	import JsonView from "./JsonView.svelte";
	import NotebookView from "./NotebookView.svelte";
	import Stage3D from "./Stage3D.svelte";
	import TableView from "./TableView.svelte";
	import { variantsOf, type ExampleView } from "./manifest.ts";
	import { resolveSource, sideParams } from "./sources.ts";
	import { fileViewer, type ModViewer } from "./viewer-choice.ts";

	interface Props {
		example: ExampleView;
		path: string;
		/** The bundle's text files read so far, by path (a page's css and js are inlined from these). */
		texts: Readonly<Record<string, string>>;
		/** A URL the browser can load the file from (a blob or data URL), for pictures, media, PDFs and models. */
		url?: string;
		/** Why it could not be read. */
		error?: string;
		mods?: readonly ModViewer[];
		/** Draws a mod's viewer (the route's SlotHost) for this file. */
		modView?: Snippet<[string, string]>;
		/** Where Open and Download go. */
		href?: string;
		/** What a page in the frame posted itself (a playground's messages). */
		onmessage?: (data: unknown) => void;
		compact?: boolean;
	}

	let { example, path, texts, url, error, mods = [], modView, href, onmessage, compact = false }: Props = $props();

	const name = $derived(path.split("/").pop() ?? path);
	const how = $derived(fileViewer(path, mods));
	const format = $derived(how.format);
	const text = $derived(texts[path]);
	const file = $derived(example.files.find((f) => f.path === path));

	let lines = $state<{ path: string; text: string; lines: string[] } | null>(null); // ui-state: the code once highlighted (async)
	$effect(() => {
		if (format !== "code" || text === undefined) return;
		const p = path;
		const t = text;
		let stale = false;
		highlightLines(t, p).then((l) => {
			if (!stale) lines = { path: p, text: t, lines: l };
		});
		return () => {
			stale = true;
		};
	});

	const preview = $derived.by((): FilePreviewText => {
		if (error) return { status: "error", text: "", truncated: false, error };
		if (text === undefined) return { status: "loading", text: "", truncated: false };
		if (format === "markdown") return { status: "ready", text, truncated: false, html: renderMarkdown(text) };
		if (format === "code") return { status: "ready", text, truncated: false, lines: lines && lines.path === path && lines.text === text ? lines.lines : undefined };
		return { status: "ready", text, truncated: false };
	});

	/** The model alone in the viewport: the example's manifest, opened on this file. */
	const model = $derived.by(() => {
		if (format !== "model") return null;
		const manifest = { ...example.manifest, kind: "model" as const, entry: path, variants: [], params: [] };
		const files = example.files.map((f) => (f.path === path && url ? { ...f, url } : f));
		const main = variantsOf(manifest)[0]!;
		return { manifest, variants: [main], sources: { [main.id]: resolveSource(manifest, undefined, files, texts) }, params: { [main.id]: sideParams([], {}, undefined) } };
	});
</script>

{#snippet reading()}
	<div class="center"><EmptyState size="sm" icon="loader-circle">Reading {name}…</EmptyState></div>
{/snippet}

{#snippet failed()}
	<div class="center"><EmptyState size="sm" icon="triangle-alert" title="{name} could not be read">{error}</EmptyState></div>
{/snippet}

<div class="fv" data-example-file={format}>
	{#if how.mod && modView}
		{@render modView(how.mod, path)}
	{:else if error && format !== "model"}
		{@render failed()}
	{:else if model}
		{#key path}
			<Stage3D manifest={model.manifest} variants={model.variants} sources={model.sources} params={model.params} {compact} />
		{/key}
	{:else if format === "html"}
		{#if text === undefined}{@render reading()}{:else}
			<div class="frame">
				{#key path}<ViewFrame html={inlineFrameFile(texts, path) ?? ""} network={[]} title="{example.manifest.title}: {name}" fill onpage={onmessage} />{/key}
			</div>
		{/if}
	{:else if format === "image" || format === "svg" || format === "video" || format === "audio" || format === "pdf"}
		{#if !url}{@render reading()}{:else}
			<div class={["media", format]}>
				<FilePreview kind={format === "svg" ? "image" : format} {name} mode="full" src={url} />
			</div>
		{/if}
	{:else if format === "table"}
		{#if text === undefined}{@render reading()}{:else}<TableView {name} {text} />{/if}
	{:else if format === "json"}
		{#if text === undefined}{@render reading()}{:else}<JsonView {name} {text} />{/if}
	{:else if format === "notebook"}
		{#if text === undefined}{@render reading()}{:else}<NotebookView {name} {text} />{/if}
	{:else if format === "markdown" || format === "code" || format === "text"}
		<div class="text"><FilePreview kind={format} {name} mode="full" text={preview} /></div>
	{:else}
		<div class="center">
			<EmptyState size="sm" icon="file" title={name}>
				{file?.size !== undefined ? `${formatBytes(file.size)} · ` : ""}Yard has no preview for this file, and no mod's viewer says it draws it.
				{#if href}
					<div class="acts">
						<a class="p-btn sm" {href} target="_blank" rel="noreferrer"><Icon name="external-link" size={14} />Open</a>
						<a class="p-btn sm" {href} download={name}><Icon name="download" size={14} />Download</a>
					</div>
				{/if}
			</EmptyState>
		</div>
	{/if}
</div>

<style>
	.fv {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.center {
		flex: 1;
		display: grid;
		place-items: center;
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		padding: var(--s5);
	}
	.frame,
	.media,
	.text {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 360px;
		border-radius: var(--r-3);
		overflow: hidden;
		box-shadow: inset 0 0 0 1px var(--line);
		background: var(--sunken);
	}
	.media.audio {
		min-height: 0;
		flex: none;
		padding: var(--s4);
	}
	.media.pdf {
		min-height: 520px;
	}
	.text {
		background: var(--bg);
		overflow: auto;
	}
	.acts {
		display: flex;
		gap: var(--s2);
		justify-content: center;
		margin-top: var(--s3);
	}
</style>
