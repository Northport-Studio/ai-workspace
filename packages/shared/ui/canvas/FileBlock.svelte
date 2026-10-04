<script lang="ts" module>
	/** A file that has a rendered view: Markdown as sanitised HTML, JSON as its parsed value. */
	export type FileBlockPreview = { kind: "markdown"; html: string } | { kind: "json"; value: unknown };
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";
	import FilePreview from "./FilePreview.svelte";
	import JsonTree from "./JsonTree.svelte";
	import ViewSwitch, { type FileView } from "./ViewSwitch.svelte";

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
<div class="flex h-full flex-col overflow-hidden rounded-[12px] border border-accent/30 bg-surface leading-[normal]" data-file-view={preview ? view : undefined}>
	<div class="flex flex-none items-center gap-[8px] border-b border-line-faint px-[11px] py-[8px]">
		<Badge tone="muted" size="xs">FILE · RO</Badge>
		<span class="flex min-w-0 flex-1 font-mono text-[11.5px]">
			<span class="truncate">{path}</span>
			{#if range}<span class="flex-none text-accent-text">{range}</span>{/if}
		</span>
		{#if preview}<ViewSwitch {view} onchange={(next) => onview?.(next)} class="-my-[3px]" />{/if}
	</div>
	{#if rendered?.kind === "markdown"}
		<div class={cx("flex flex-col", fill ? "min-h-0 flex-1" : "max-h-[260px]")}>
			<FilePreview kind="markdown" name={path} text={{ status: "ready", text: "", truncated: false, html: rendered.html }} fill scroll />
		</div>
	{:else if rendered?.kind === "json"}
		<JsonTree value={rendered.value} class={fill ? "flex-1" : "max-h-[260px]"} />
	{:else}
		<div class="hljs-host min-h-0 flex-1 overflow-auto overscroll-contain whitespace-pre px-[11px] py-[8px] font-mono text-[11px] leading-[1.7] text-fg-3">
			{#if html !== undefined}{@html html}{:else}{lines.join("\n")}{/if}
		</div>
	{/if}
	<div class="flex-none truncate px-[11px] pb-[8px] font-mono text-[10px] text-fg-6">from {repo}</div>
</div>
