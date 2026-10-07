<script lang="ts" module>
	export type ChatRole = "user" | "assistant" | "log";
	export type ChatLogTone = "muted" | "accent" | "green" | "red";
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";

	interface Props {
		role: ChatRole;
		text?: string;
		/** Already-sanitised markdown HTML for assistant messages; wins over `text`. */
		html?: string;
		/** Clock time shown before a log line, e.g. `09:12`. */
		time?: string;
		tone?: ChatLogTone;
		/** Name shown above a user bubble written by someone else. */
		author?: string;
		/** The author's user id: their avatar, in their colour, goes beside the name. */
		authorId?: string;
		/** Blinking caret after the text while the reply is still arriving. */
		streaming?: boolean;
		/** A log line's link, opened in a new tab (a pull request on GitHub). */
		href?: string;
		/** What the link says, e.g. `#12`. */
		linkLabel?: string;
	}

	let { role, text = "", html, time, tone = "muted", author, authorId, streaming = false, href, linkLabel }: Props = $props();

	const TONES: Record<ChatLogTone, string> = { muted: "text-fg-4", accent: "text-accent-text", green: "text-green", red: "text-red" };
</script>

{#if role === "user"}
	<div class="flex flex-col items-end gap-[3px]">
		{#if author}
			<span class="flex items-center gap-[5px] pr-[2px] text-[10.5px] text-fg-4" data-chat-author={author}>
				{#if authorId}<Avatar name={author} seed={authorId} size={14} />{/if}{author}
			</span>
		{/if}
		<div class="max-w-[88%] whitespace-pre-wrap break-words rounded-[10px_10px_3px_10px] bg-hover-2 px-[11px] py-[9px] text-[12.5px] leading-[1.5] text-fg">{text}</div>
	</div>
{:else if role === "log"}
	<div class="flex gap-[8px] font-mono text-[11px] text-fg-5">
		{#if time}<span class="flex-none">{time}</span>{/if}
		<span class="min-w-0 break-words {TONES[tone]}">{text}</span>
		{#if href}<a {href} target="_blank" rel="noopener noreferrer" class="flex-none text-accent-link underline-offset-2 transition-colors duration-100 hover:text-accent-link-hover hover:underline">{linkLabel ?? "open"}</a>{/if}
	</div>
{:else if html !== undefined}
	<div class="chat-md min-w-0 break-words text-[12.5px] leading-[1.55] text-fg-2" class:streaming>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the caller -->
		{@html html}
	</div>
{:else}
	<div class="chat-text min-w-0 whitespace-pre-wrap break-words text-[12.5px] leading-[1.55] text-fg-2" class:streaming>{text}</div>
{/if}

<style>
	/* Streaming caret: after plain text, or after the last markdown block. */
	.chat-text.streaming::after,
	.chat-md.streaming:empty::after,
	.chat-md.streaming > :global(:last-child)::after {
		content: "";
		display: inline-block;
		width: 6px;
		height: 13px;
		margin-left: 2px;
		vertical-align: -2px;
		border-radius: 1px;
		background: var(--color-accent);
		animation: chat-caret 1s steps(2, start) infinite;
	}

	@keyframes chat-caret {
		to {
			visibility: hidden;
		}
	}

	.chat-md :global(p) {
		margin: 0;
	}

	/* `:not(:first-child)` rather than `* + *`: it has to outweigh the `margin: 0` on paragraphs and headings above. */
	.chat-md > :global(:not(:first-child)) {
		margin-top: 8px;
	}

	.chat-md :global(h1),
	.chat-md :global(h2),
	.chat-md :global(h3),
	.chat-md :global(h4) {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg);
	}

	.chat-md :global(strong) {
		font-weight: 600;
		color: var(--color-fg);
	}

	.chat-md :global(code) {
		font-family: var(--font-mono);
		font-size: 11.5px;
		background: var(--color-hover-2);
		border-radius: 4px;
		padding: 1px 4px;
	}

	.chat-md :global(pre) {
		margin: 0;
		background: var(--color-bg-deep);
		border-radius: 8px;
		padding: 10px 12px;
		font: 11.5px/1.6 var(--font-mono);
		overflow: auto;
	}

	.chat-md :global(pre code) {
		background: transparent;
		padding: 0;
		font-size: inherit;
	}

	.chat-md :global(ul),
	.chat-md :global(ol) {
		margin: 0;
		padding-left: 18px;
	}

	.chat-md :global(ul) {
		list-style: disc;
	}

	.chat-md :global(ol) {
		list-style: decimal;
	}

	.chat-md :global(li + li) {
		margin-top: 3px;
	}

	.chat-md :global(li::marker) {
		color: var(--color-fg-5);
	}

	.chat-md :global(a) {
		color: var(--color-accent-link);
		text-decoration: underline;
	}

	.chat-md :global(a:hover) {
		color: var(--color-accent-link-hover);
	}

	/* A file name that opens the file: it keeps looking like code, in the link colour. */
	.chat-md :global(a[data-file-link]:has(code)) {
		text-decoration: none;
	}

	.chat-md :global(a[data-file-link] code) {
		color: var(--color-accent-link);
		transition: color 100ms;
	}

	.chat-md :global(a[data-file-link]:hover code) {
		color: var(--color-accent-link-hover);
		text-decoration: underline;
	}

	.chat-md :global(blockquote) {
		margin: 0;
		padding-left: 10px;
		border-left: 2px solid var(--color-line-3);
		color: var(--color-fg-3);
	}

	/* Media from the workspace: as wide as the column at most, a picture never taller than a screenful of chat. */
	.chat-md :global(img),
	.chat-md :global(video) {
		display: block;
		max-width: 100%;
		max-height: 360px;
		height: auto;
		border-radius: 8px;
		border: 1px solid var(--color-line-soft);
	}

	.chat-md :global(audio) {
		display: block;
		width: 100%;
	}

	.chat-md :global(a.chat-media) {
		display: inline-block;
		text-decoration: none;
	}

	/* GFM tables: hairlines, the header row filled. A wide one scrolls inside its own box, never the chat. */
	.chat-md :global(.md-table) {
		max-width: 100%;
		overflow-x: auto;
	}

	/* As wide as its content up to a readable cap: past the column's width it scrolls rather than squeezing every cell. */
	.chat-md :global(table) {
		width: max-content;
		max-width: 48em;
		border-collapse: collapse;
		font-size: 12px;
		line-height: 1.45;
	}

	.chat-md :global(:is(th, td)) {
		min-width: 2em;
		padding: 3px 7px;
		border: 1px solid var(--color-line);
		text-align: left;
		vertical-align: top;
		overflow-wrap: break-word;
	}

	.chat-md :global(th) {
		background: var(--color-hover-2);
		color: var(--color-fg);
		font-weight: 600;
	}

	.chat-md :global(hr) {
		border: none;
		border-top: 1px solid var(--color-line);
	}
</style>
