<script lang="ts" module>
	/** What a file is shown as. HTML, XML and SVG are `code`: they are read, never rendered. */
	export type FilePreviewKind = "markdown" | "text" | "code" | "image" | "video" | "audio" | "pdf" | "other";

	/** The text of a file that was read for its preview. */
	export interface FilePreviewText {
		status: "loading" | "ready" | "binary" | "error";
		text: string;
		/** Only the head of the file was read. */
		truncated: boolean;
		/** Markdown, already rendered and sanitised by the caller. */
		html?: string;
		/** Code, already highlighted by the caller (highlight.js markup), one string per line. */
		lines?: string[];
		/** Why the last read failed (`runner_offline`, `not_found`, …). With text this is a stale copy. */
		error?: string;
		/** Being read again; what is shown stays until it has arrived. */
		refreshing?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The preview of one file: rendered Markdown, plain text, highlighted code,
	 * an image, a video or audio player, or a PDF in the browser's viewer.
	 * `block` sizes it to a canvas block (still, and cut off with a fade);
	 * `full` takes the room it is given and scrolls (the expanded view).
	 */
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		kind: FilePreviewKind;
		name: string;
		mode?: "block" | "full";
		/** Where the browser loads an image, a video, audio or a PDF from. Empty: a placeholder. */
		src?: string;
		/** For markdown, text and code. */
		text?: FilePreviewText;
		/** Size of a block's preview area: it takes all the room the block has. Otherwise a height that suits the kind. */
		fill?: boolean;
		/** The runner is offline: said instead of "could not be read". */
		offline?: boolean;
		/** How much is read of a text file, for the "truncated" line, e.g. `64 KB`. */
		limit?: string;
		/** A block's text scrolls instead of being cut off with a fade (a repository file, shown whole). */
		scroll?: boolean;
		/** "Try again" after a failed read. */
		onretry?: () => void;
	}

	let { kind, name, mode = "block", src, text, fill = false, offline = false, limit = "64 KB", scroll = false, onretry }: Props = $props();

	const full = $derived(mode === "full");
	const textual = $derived(kind === "markdown" || kind === "text" || kind === "code");
	/** A block's preview area: as tall as the kind wants, or all of the block's own height. */
	const HEIGHTS: Record<FilePreviewKind, string> = { markdown: "max-h-[190px]", text: "max-h-[190px]", code: "max-h-[190px]", image: "h-[140px]", video: "aspect-video", audio: "", pdf: "h-[230px]", other: "" };
	const area = $derived(full ? "min-h-0 flex-1" : fill ? "min-h-0 flex-1" : HEIGHTS[kind]);
	const failed = $derived(text?.status === "error");
	const numberWidth = $derived(`${String(text?.lines?.length ?? 1).length}ch`);
	const pdfSrc = $derived(src ? `${src}#${full ? "view=FitH" : "toolbar=0&navpanes=0&scrollbar=0&view=FitH"}` : undefined);
	const reason = $derived(
		offline || text?.error === "runner_offline" ? "The runner is offline. The preview shows when it is back." : text?.error === "not_found" ? "This file is not there any more." : "The file could not be read.",
	);
</script>

{#snippet message(textLine: string, retry = false)}
	<div class="flex h-full min-h-[64px] flex-col items-center justify-center gap-[6px] px-[12px] py-[10px] text-center text-[11.5px] leading-[1.45] text-fg-4" data-file-preview-message>
		<span>{textLine}</span>
		{#if retry && onretry && !offline}
			<button type="button" data-nodrag class="rounded-[6px] border border-line-3 bg-transparent px-[8px] py-[2px] text-[11px] text-fg-2 hover:bg-hover-3" onclick={onretry}>Try again</button>
		{/if}
	</div>
{/snippet}

<div
	class={cx("relative flex min-w-0 flex-col overflow-hidden", area, kind !== "audio" && !full && "rounded-[7px] bg-bg-deep", full && "bg-input")}
	data-file-preview={kind}
	data-preview-state={textual ? (text?.status ?? "idle") : src ? "ready" : "idle"}
>
	{#if kind === "image"}
		{#if src}
			<img {src} alt={name} draggable="false" class={cx("h-full w-full select-none", full || fill ? "object-contain" : "object-cover")} />
		{:else}
			<div class="placeholder-stripes h-full w-full"></div>
		{/if}
	{:else if kind === "video"}
		{#if src}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video {src} controls preload="metadata" playsinline data-nodrag class="h-full w-full bg-bg-deep object-contain" aria-label={name}></video>
		{:else}
			<div class="placeholder-stripes grid h-full w-full place-items-center text-fg-5"><Icon name="play" size={18} /></div>
		{/if}
	{:else if kind === "audio"}
		<div class={cx("flex items-center", full ? "h-full justify-center p-[24px]" : "")}>
			{#if src}
				<audio {src} controls preload="metadata" data-nodrag class={cx("h-[36px] w-full", full && "max-w-[520px]")} aria-label={name}></audio>
			{:else}
				<div class="placeholder-stripes h-[36px] w-full rounded-[18px]"></div>
			{/if}
		</div>
	{:else if kind === "pdf"}
		{#if src}
			<!-- The browser's own PDF viewer. On a canvas it is a picture of the first page: the block is dragged, not the document. -->
			<iframe src={pdfSrc} title={`PDF: ${name}`} class={cx("h-full w-full border-0 bg-white", !full && "pointer-events-none")} inert={!full}></iframe>
		{:else if failed}
			{@render message(reason, true)}
		{:else}
			<div class="placeholder-stripes grid h-full w-full place-items-center text-fg-5"><Icon name="file" size={18} /></div>
		{/if}
	{:else if textual}
		{#if !text || text.status === "loading"}
			<div class="flex flex-col gap-[7px] px-[11px] py-[10px]" aria-label="Loading the preview" role="status">
				{#each [82, 64, 90, 48, 70] as width, i (i)}<span class="h-[7px] animate-pulse rounded-[3px] bg-line-2" style="width:{width}%"></span>{/each}
			</div>
		{:else if text.status === "binary"}
			{@render message("Binary file: no text to show.")}
		{:else if text.status === "error"}
			{@render message(reason, true)}
		{:else}
			<div class={cx("min-h-0 flex-1", full || scroll ? "overflow-auto overscroll-contain" : "overflow-hidden")} data-file-preview-body>
				{#if kind === "markdown"}
					<div class={cx("file-md break-words text-fg-2", full ? "mx-auto max-w-[760px] px-[28px] py-[24px] text-[14px] leading-[1.6]" : "px-[11px] py-[9px] text-[11.5px] leading-[1.5]")}>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- rendered and sanitised by the caller: raw HTML escaped, only workspace images -->
						{@html text.html ?? ""}
					</div>
				{:else if kind === "code" && text.lines}
					<div class={cx("hljs-host w-max min-w-full font-mono text-fg-3", full ? "py-[12px] text-[12.5px] leading-[1.75]" : "py-[8px] text-[10.5px] leading-[1.65]")}>
						{#each text.lines as line, i (i)}
							<div class={cx("flex", full ? "gap-[14px] px-[14px]" : "gap-[10px] px-[10px]")}>
								<span class="flex-none select-none text-right text-fg-6" style="width:{numberWidth}">{i + 1}</span>
								<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlight.js output of escaped text -->
								<span class="whitespace-pre">{@html line || " "}</span>
							</div>
						{/each}
					</div>
				{:else}
					<pre class={cx("m-0 whitespace-pre-wrap break-words font-mono text-fg-3", full ? "px-[20px] py-[16px] text-[12.5px] leading-[1.7]" : "px-[11px] py-[9px] text-[10.5px] leading-[1.6]")}>{text.text}</pre>
				{/if}
				{#if text.truncated && full}
					<div class="px-[20px] pb-[16px] font-mono text-[11px] text-fg-5" data-file-preview-truncated>… truncated: only the first {limit} are shown. Download the file for the rest.</div>
				{/if}
			</div>
			{#if !full && !scroll}
				<!-- Cut off at the bottom of the block: it fades rather than ends mid-line. -->
				<div class="pointer-events-none absolute inset-x-0 bottom-0 h-[28px] bg-gradient-to-b from-transparent to-bg-deep"></div>
			{/if}
			{#if text.truncated && !full}
				<span class="absolute bottom-[4px] right-[8px] font-mono text-[9.5px] text-fg-5" data-file-preview-truncated>… truncated</span>
			{/if}
			{#if text.error && !text.refreshing}
				<span class={cx("absolute right-[8px] top-[6px] rounded-[4px] bg-surface-3/90 px-[5px] py-[1px] font-mono text-[9.5px]", "text-fg-4")} title={reason}>last copy</span>
			{/if}
		{/if}
	{/if}
</div>

<style>
	.file-md :global(p),
	.file-md :global(ul),
	.file-md :global(ol),
	.file-md :global(pre),
	.file-md :global(blockquote),
	.file-md :global(table) {
		margin: 0;
	}

	.file-md > :global(:not(:first-child)) {
		margin-top: 0.6em;
	}

	.file-md :global(h1),
	.file-md :global(h2),
	.file-md :global(h3),
	.file-md :global(h4),
	.file-md :global(h5),
	.file-md :global(h6) {
		margin: 0;
		font-weight: 600;
		line-height: 1.3;
		color: var(--color-fg);
	}

	.file-md :global(h1) {
		font-size: 1.45em;
	}

	.file-md :global(h2) {
		font-size: 1.25em;
	}

	.file-md :global(h3) {
		font-size: 1.1em;
	}

	.file-md :global(strong) {
		font-weight: 600;
		color: var(--color-fg);
	}

	.file-md :global(code) {
		font-family: var(--font-mono);
		font-size: 0.92em;
		background: var(--color-hover-2);
		border-radius: 4px;
		padding: 1px 4px;
	}

	.file-md :global(pre) {
		background: var(--color-surface-3);
		border-radius: 7px;
		padding: 8px 10px;
		overflow: hidden;
	}

	.file-md :global(pre code) {
		background: transparent;
		padding: 0;
		font-size: inherit;
	}

	.file-md :global(ul),
	.file-md :global(ol) {
		padding-left: 1.3em;
	}

	.file-md :global(ul) {
		list-style: disc;
	}

	.file-md :global(ol) {
		list-style: decimal;
	}

	.file-md :global(li::marker) {
		color: var(--color-fg-5);
	}

	.file-md :global(blockquote) {
		border-left: 2px solid var(--color-line-3);
		padding-left: 0.8em;
		color: var(--color-fg-3);
	}

	.file-md :global(hr) {
		border: 0;
		border-top: 1px solid var(--color-line-soft);
	}

	.file-md :global(a) {
		color: var(--color-accent-link);
		text-decoration: underline;
	}

	/* A link that leaves Yard says so. Drawn in the link's own colour. */
	.file-md :global(a[href^="http://"]:not([data-workspace-file])::after),
	.file-md :global(a[href^="https://"]:not([data-workspace-file])::after) {
		content: "";
		display: inline-block;
		width: 0.75em;
		height: 0.75em;
		margin-left: 0.2em;
		vertical-align: -0.05em;
		background-color: currentColor;
		opacity: 0.7;
		mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M15 3h6v6'/%3E%3Cpath d='M10 14 21 3'/%3E%3Cpath d='M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'/%3E%3C/svg%3E") center / contain no-repeat;
	}

	.file-md :global(img) {
		display: block;
		max-width: 100%;
		height: auto;
		border-radius: 8px;
	}

	/* A wide table scrolls inside its own box. */
	.file-md :global(.md-table) {
		max-width: 100%;
		overflow-x: auto;
	}

	.file-md :global(table) {
		border-collapse: collapse;
	}

	.file-md :global(th),
	.file-md :global(td) {
		border: 1px solid var(--color-line-soft);
		padding: 2px 6px;
		text-align: left;
	}
</style>
