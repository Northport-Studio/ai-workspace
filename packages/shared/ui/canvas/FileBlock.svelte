<script lang="ts" module>
	/** A file that has a rendered view: Markdown as sanitised HTML, JSON as its parsed value. */
	export type FileBlockPreview = { kind: "markdown"; html: string } | { kind: "json"; value: unknown };
</script>

<script lang="ts">
		import { cx } from "../cx.ts";
	import FilePreview from "./FilePreview.svelte";
	import JsonTree from "./JsonTree.svelte";
	import Tag from "../Tag.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import { fileViewItems, type FileView } from "./views.ts";

	interface Props {
		/** Path inside the repo. */
		path: string;
		/** `owner/name` the file was extracted from. */
		repo: string;
		/** Plain preview lines. */
		lines?: string[];
		/** Pre-highlighted lines (highlight.js markup); wins over `lines`. */
		html?: string;
		/** Line range tag after the path, e.g. `:12–18`. */
		range?: string;
		/** The file rendered. With it the block has "View" and "Raw" tabs in its top right corner, and `view` says which is shown. */
		preview?: FileBlockPreview;
		view?: FileView;
		onview?: (view: FileView) => void;
		/** The block has a height of its own: the rendered view takes all of it. Otherwise it stops growing and scrolls. */
		fill?: boolean;
	}

	let { path, repo, lines = [], html, range, preview, view = "preview", onview, fill = false }: Props = $props();

	const rendered = $derived(preview && view === "preview" ? preview : undefined);
</script>

<!-- In a block with a height of its own the code takes the room between the path and the source line, and scrolls. -->
<div class="flex h-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" data-file-view={preview ? view : undefined}>
	<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		<Tag>File</Tag>
		<Tag>Read-only</Tag>
		<span class="flex min-w-0 flex-1 font-mono text-(length:--text-sm)/(--lh)">
			<span class="truncate">{path}</span>
			{#if range}<span class="flex-none text-accent-text">{range}</span>{/if}
		</span>
		{#if preview}<Segmented role="radio" size="sm" label="How the file is shown" data-nodrag items={fileViewItems()} value={view} onchange={(next) => onview?.(next as FileView)} class="-my-0.5" />{/if}
	</div>
	{#if rendered?.kind === "markdown"}
		<div class={cx("flex flex-col", fill ? "min-h-0 flex-1" : "max-h-[260px]")}>
			<FilePreview kind="markdown" name={path} text={{ status: "ready", text: "", truncated: false, html: rendered.html }} fill scroll />
		</div>
	{:else if rendered?.kind === "json"}
		<JsonTree value={rendered.value} class={fill ? "flex-1" : "max-h-[260px]"} />
	{:else}
		<!-- Focusable so the keyboard can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label="Code of {path}" tabindex="0" data-scroll class="hljs-host min-h-0 flex-1 overflow-auto overscroll-contain whitespace-pre px-3 py-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">
			{#if html !== undefined}{@html html}{:else}{lines.join("\n")}{/if}
		</div>
	{/if}
	<div class="flex-none truncate px-3 pb-2 text-(length:--text-sm)/(--lh) text-(--text-2)">From <span class="font-mono">{repo}</span></div>
</div>
