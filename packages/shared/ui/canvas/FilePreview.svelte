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
	import Tag from "../Tag.svelte";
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
		/** A line of code to mark and scroll to (a search hit), 1-based. */
		line?: number;
	}

	let { kind, name, mode = "block", src, text, fill = false, offline = false, limit = "64 KB", scroll = false, onretry, line = 0 }: Props = $props();

	// The marked line is scrolled to once its file has been read.
	let codeHost = $state<HTMLElement>();
	$effect(() => {
		if (!line || !codeHost || !text?.lines) return;
		codeHost.querySelector(`[data-preview-line="${line}"]`)?.scrollIntoView({ block: "center" });
	});

	const full = $derived(mode === "full");
	const textual = $derived(kind === "markdown" || kind === "text" || kind === "code");
	/** A block's preview area: as tall as the kind wants, or all of the block's own height. */
	const HEIGHTS: Record<FilePreviewKind, string> = { markdown: "max-h-[190px]", text: "max-h-[190px]", code: "max-h-[190px]", image: "h-[140px]", video: "aspect-video", audio: "", pdf: "h-[230px]", other: "" };
	const area = $derived(full ? "min-h-0 flex-1" : fill ? "min-h-0 flex-1" : HEIGHTS[kind]);
	const failed = $derived(text?.status === "error");
	const numberWidth = $derived(`${String(text?.lines?.length ?? 1).length}ch`);
	const pdfSrc = $derived(src ? `${src}#${full ? "view=FitH" : "toolbar=0&navpanes=0&scrollbar=0&view=FitH"}` : undefined);
	/** A sheet (CSV, TSV): its first rows as a table, with how many rows and columns it has. */
	const sheet = $derived.by(() => {
		if (kind !== "text" || !/\.(csv|tsv)$/i.test(name) || text?.status !== "ready") return null;
		const sep = /\.tsv$/i.test(name) ? "\t" : ",";
		const lines = text.text.split(/\r?\n/).filter((line) => line.length > 0);
		const split = (line: string) => line.split(sep).map((cell) => cell.replace(/^"|"$/g, ""));
		const rows = lines.map(split);
		const columns = Math.max(0, ...rows.map((row) => row.length));
		return { head: rows[0] ?? [], body: rows.slice(1, full ? 200 : 6), rows: Math.max(0, rows.length - 1), columns, more: text.truncated };
	});
	const reason = $derived(
		offline || text?.error === "runner_offline" ? "The computer is offline. The preview shows when it is back." : text?.error === "not_found" ? "This file is not there any more." : "The file could not be read.",
	);
</script>

{#snippet message(textLine: string, retry = false)}
	<div class="flex h-full min-h-[64px] flex-col items-center justify-center gap-1.5 px-3 py-2.5 text-center text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-preview-message>
		<span>{textLine}</span>
		{#if retry && onretry && !offline}
			<button type="button" data-nodrag class="h-8 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover)" onclick={onretry}>Try again</button>
		{/if}
	</div>
{/snippet}

<div
	class={cx("relative flex min-w-0 flex-col overflow-hidden", area, kind !== "audio" && !full && "rounded-(--r-2) bg-bg", full && "bg-bg")}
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
			<video {src} controls preload="metadata" playsinline data-nodrag class="h-full w-full bg-bg object-contain" aria-label={name}></video>
		{:else}
			<div class="placeholder-stripes grid h-full w-full place-items-center text-(--text-2)"><Icon name="play" size={18} /></div>
		{/if}
	{:else if kind === "audio"}
		<div class={cx("flex items-center", full ? "h-full justify-center p-[24px]" : "")}>
			{#if src}
				<audio {src} controls preload="metadata" data-nodrag class={cx("h-[36px] w-full", full && "max-w-[520px]")} aria-label={name}></audio>
			{:else}
				<div class="placeholder-stripes h-[36px] w-full rounded-(--r-3)"></div>
			{/if}
		</div>
	{:else if kind === "pdf"}
		{#if src}
			<!-- The browser's own PDF viewer. On a canvas it is a picture of the first page: the block is dragged, not the document. -->
			<iframe src={pdfSrc} title={`PDF: ${name}`} class={cx("h-full w-full border-0 bg-white", !full && "pointer-events-none")} inert={!full}></iframe>
		{:else if failed}
			{@render message(reason, true)}
		{:else}
			<div class="placeholder-stripes grid h-full w-full place-items-center text-(--text-2)"><Icon name="file" size={18} /></div>
		{/if}
	{:else if textual}
		{#if !text || text.status === "loading"}
			<div class="flex flex-col gap-[7px] px-[11px] py-[10px]" aria-label="Loading the preview" role="status">
				{#each [82, 64, 90, 48, 70] as width, i (i)}<span class="h-[7px] rounded-(--r-2) bg-line-strong" style="width:{width}%"></span>{/each}
			</div>
		{:else if text.status === "binary"}
			{@render message("Binary file: no text to show.")}
		{:else if text.status === "error"}
			{@render message(reason, true)}
		{:else}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class={cx("min-h-0 flex-1", full || scroll ? "overflow-auto overscroll-contain" : "overflow-hidden")} role={full || scroll ? "region" : undefined} aria-label={full || scroll ? name : undefined} tabindex={full || scroll ? 0 : undefined} data-scroll={full || scroll ? "" : undefined} data-file-preview-body>
				{#if sheet}
					<div class="flex flex-col" data-file-preview-sheet>
						<table class="w-full border-collapse text-left text-(length:--text-sm)/(--lh)">
							<thead class="bg-(--panel)"><tr>{#each sheet.head as cell, i (i)}<th scope="col" class="truncate border-b border-line px-2 py-1 font-medium">{cell}</th>{/each}</tr></thead>
							<tbody>
								{#each sheet.body as row, r (r)}
									<tr>{#each row as cell, i (i)}<td class="max-w-[160px] truncate border-b border-line px-2 py-1">{cell}</td>{/each}</tr>
								{/each}
							</tbody>
						</table>
						<p class="m-0 px-2 py-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{sheet.more ? "At least " : ""}{sheet.rows} {sheet.rows === 1 ? "row" : "rows"}, {sheet.columns} {sheet.columns === 1 ? "column" : "columns"}</p>
					</div>
				{:else if kind === "markdown"}
					<div class={cx("file-md break-words text-fg", full ? "mx-auto max-w-[760px] px-[28px] py-6 text-reading" : "px-3 py-2 text-(length:--text-sm)/(--lh)")}>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- rendered and sanitised by the caller: raw HTML escaped, only workspace images -->
						{@html text.html ?? ""}
					</div>
				{:else if kind === "code" && text.lines}
					<div bind:this={codeHost} class={cx("hljs-host w-max min-w-full font-mono text-(--text-2)", full ? "py-[12px] text-(length:--text-sm)/(--lh)" : "py-[8px] text-(length:--text-sm)/(--lh)")}>
						{#each text.lines as code, i (i)}
							<div class={cx("flex", full ? "gap-[14px] px-[14px]" : "gap-[10px] px-[10px]", line === i + 1 && "bg-warn-bg")} data-preview-line={i + 1} data-preview-marked={line === i + 1 ? "" : undefined}>
								<span class="flex-none select-none text-right text-(--text-2)" style="width:{numberWidth}">{i + 1}</span>
								<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlight.js output of escaped text -->
								<span class="whitespace-pre">{@html code || " "}</span>
							</div>
						{/each}
					</div>
				{:else}
					<pre class={cx("m-0 whitespace-pre-wrap break-words font-mono text-(--text-2)", full ? "px-[20px] py-[16px] text-(length:--text-sm)/(--lh)" : "px-[11px] py-[9px] text-(length:--text-sm)/(--lh)")}>{text.text}</pre>
				{/if}
				{#if text.truncated && full}
					<div class="px-5 pb-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-preview-truncated>Truncated: only the first {limit} are shown. Download the file for the rest.</div>
				{/if}
			</div>
			{#if text.truncated && !full}
				<span class="absolute bottom-1 right-2 rounded-(--r-2) bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-preview-truncated>Truncated</span>
			{/if}
			{#if text.error && !text.refreshing}
				<span class="absolute right-2 top-1.5 flex" title={reason}><Tag>Last copy</Tag></span>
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
		color: var(--text);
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
		color: var(--text);
	}

	.file-md :global(code) {
		font-family: var(--font-mono);
		font-size: max(0.875rem, 0.92em);
		background: var(--surface-hover);
		border-radius: var(--radius-control);
		padding: 1px 4px;
	}

	.file-md :global(pre) {
		background: var(--surface);
		border-radius: var(--radius-control);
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
		color: var(--text-muted);
	}

	.file-md :global(blockquote) {
		border-left: 2px solid var(--line-strong);
		padding-left: 0.8em;
		color: var(--text-muted);
	}

	.file-md :global(hr) {
		border: 0;
		border-top: 1px solid var(--line);
	}

	.file-md :global(a) {
		color: var(--accent-text);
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
		border-radius: var(--radius-panel);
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
		border: 1px solid var(--line);
		padding: 2px 6px;
		text-align: left;
	}
</style>
