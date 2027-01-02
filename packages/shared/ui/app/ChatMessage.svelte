<script lang="ts" module>
	export type ChatRole = "user" | "assistant" | "log";
	/** A status tone; the old names (`muted`, `accent`, `green`, `red`) still map. */
	export type ChatLogTone = "neutral" | "info" | "ok" | "warn" | "danger" | "muted" | "accent" | "green" | "red";
	/** A piece of a person's message: words as written, or a mention drawn as a chip. */
	export type ChatMessagePart = { text: string } | { chip: import("../mention-chip.ts").MentionChipProps };
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";
	import MentionChip from "./MentionChip.svelte";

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
		/** Typed into the agent's terminal session rather than sent from the chat (a log line: about that session): a terminal marker. */
		via?: "terminal";
		/** A person's message cut into words and mentions: each mention is drawn as a chip. Left out, `text` as it is. */
		parts?: ChatMessagePart[];
	}

	let { role, text = "", html, time, tone = "muted", author, authorId, streaming = false, href, linkLabel, via, parts }: Props = $props();

	const TONES: Record<ChatLogTone, string> = {
		neutral: "text-(--text-2)",
		info: "text-info-text",
		ok: "text-ok-text",
		warn: "text-warn-text",
		danger: "text-danger-text",
		muted: "text-(--text-2)",
		accent: "text-info-text",
		green: "text-ok-text",
		red: "text-danger-text",
	};
</script>

{#if role === "user"}
	<div class="flex flex-col items-end gap-[3px]">
		{#if author}
			<span class="flex items-center gap-1.5 pr-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-author={author}>
				{#if authorId}<Avatar name={author} seed={authorId} size={16} />{/if}{author}
			</span>
		{/if}
		<div class="max-w-[88%] whitespace-pre-wrap break-words rounded-(--r-3) bg-(--hover) px-3 py-2 text-(length:--text-md)/(--lh) text-fg" data-chat-bubble>{#if parts}{#each parts as part, i (i)}{#if "chip" in part}<MentionChip chip={part.chip} />{:else}{part.text}{/if}{/each}{:else}{text}{/if}</div>
		{#if via === "terminal"}
			<span class="flex items-center gap-1 pr-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-via="terminal"><Icon name="square-terminal" size={14} />Typed in the terminal</span>
		{/if}
	</div>
{:else if role === "log"}
	<div class="flex gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		{#if time}<span class="flex-none tabular-nums">{time}</span>{/if}
		{#if via === "terminal"}<span class="flex flex-none items-center self-start pt-[3px]" role="img" aria-label="Terminal session" data-chat-via="terminal"><Icon name="square-terminal" size={14} /></span>{/if}
		<span class="min-w-0 break-words {TONES[tone]}">{text}</span>
		{#if href}<a {href} target="_blank" rel="noopener noreferrer" class="flex-none text-accent-text underline underline-offset-2 transition-colors duration-150 hover:underline">{linkLabel ?? "Open"}</a>{/if}
	</div>
{:else if html !== undefined}
	<div class="chat-md min-w-0 break-words text-(length:--text-md)/(--lh) text-fg" class:streaming>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the caller -->
		{@html html}
	</div>
{:else}
	<div class="chat-text min-w-0 whitespace-pre-wrap break-words text-(length:--text-md)/(--lh) text-fg" class:streaming>{text}</div>
{/if}

<style>
	/* Streaming caret: after plain text, or after the last markdown block. */
	.chat-text.streaming::after,
	.chat-md.streaming:empty::after,
	.chat-md.streaming > :global(:last-child)::after {
		content: "";
		display: inline-block;
		width: 7px;
		height: 16px;
		margin-left: 2px;
		vertical-align: -2px;
		border-radius: var(--radius-control);
		background: var(--accent-text);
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
		margin-top: 10px;
	}

	.chat-md :global(h1),
	.chat-md :global(h2),
	.chat-md :global(h3),
	.chat-md :global(h4) {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		color: var(--text);
	}

	.chat-md :global(strong) {
		font-weight: 600;
		color: var(--text);
	}

	.chat-md :global(code) {
		font-family: var(--font-mono);
		font-size: 0.875rem;
		background: var(--surface-hover);
		border-radius: var(--radius-control);
		padding: 1px 4px;
	}

	.chat-md :global(pre) {
		margin: 0;
		background: var(--bg);
		border-radius: var(--radius-panel);
		padding: 10px 12px;
		font: 0.875rem/1.25rem var(--font-mono);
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
		padding-left: 20px;
	}

	.chat-md :global(ul) {
		list-style: disc;
	}

	.chat-md :global(ol) {
		list-style: decimal;
	}

	.chat-md :global(li + li) {
		margin-top: 4px;
	}

	.chat-md :global(li::marker) {
		color: var(--text-muted);
	}

	.chat-md :global(a) {
		color: var(--accent-text);
		text-decoration: underline;
	}

	.chat-md :global(a:hover) {
		text-decoration-thickness: 2px;
	}

	/* A code excerpt that says where it is from, with Open. */
	.chat-md :global(.md-excerpt) {
		margin: 0;
		overflow: hidden;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-panel);
	}

	.chat-md :global(.md-excerpt figcaption) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line-strong);
		background: var(--surface-hover);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}

	.chat-md :global(.md-excerpt pre) {
		margin: 0;
		border: none;
		border-radius: 0;
	}

	.chat-md :global(a.md-excerpt-open) {
		flex: none;
		padding: 2px 12px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-control);
		background: var(--surface);
		color: var(--text);
		font-family: var(--font-sans);
		text-decoration: none;
	}

	/* A file named in a reply reads as the same chip as any other reference. */
	.chat-md :global(a[data-file-link]:not(.md-excerpt-open):not(.mention-chip)) {
		/* Inline, so a long path breaks within the sentence and the chip follows it over the lines. */
		padding: 0 6px;
		box-decoration-break: clone;
		-webkit-box-decoration-break: clone;
		overflow-wrap: anywhere;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-control);
		background: var(--surface);
		color: var(--text);
		text-decoration: none;
		vertical-align: baseline;
	}

	/* A file name that opens the file: it keeps looking like code, in the link colour. */
	.chat-md :global(a[data-file-link]:has(code)) {
		text-decoration: none;
	}

	.chat-md :global(a[data-file-link] code) {
		padding: 0;
		background: none;
		color: var(--accent-text);
		transition: color 100ms;
	}

	.chat-md :global(a[data-file-link]:hover code) {
		text-decoration: underline;
	}

	.chat-md :global(blockquote) {
		margin: 0;
		padding-left: 10px;
		border-left: 2px solid var(--line-strong);
		color: var(--text-muted);
	}

	/* Media from the workspace: as wide as the column at most, a picture never taller than a screenful of chat. */
	.chat-md :global(img),
	.chat-md :global(video) {
		display: block;
		max-width: 100%;
		max-height: 360px;
		height: auto;
		border-radius: var(--radius-panel);
		border: 1px solid var(--line);
	}

	.chat-md :global(audio) {
		display: block;
		width: 100%;
	}

	.chat-md :global(a.chat-media) {
		display: inline-block;
		text-decoration: none;
	}

	/* Pictures in a row, or those the turn made: thumbnails, each opening the set in the lightbox. */
	.chat-md :global(.chat-gallery) {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
		gap: 6px;
	}

	.chat-md :global(.chat-gallery a.chat-media) {
		display: block;
		border-radius: var(--radius-panel);
	}

	.chat-md :global(.chat-gallery img) {
		width: 100%;
		max-height: none;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		object-position: top;
		background: var(--bg-subtle);
		transition: border-color 100ms;
	}

	.chat-md :global(.chat-gallery a.chat-media:hover img) {
		border-color: var(--line-strong);
	}

	.chat-md :global(.chat-gallery-label) {
		color: var(--text-muted);
		font-size: var(--text-sm);
		line-height: var(--lh);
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
		font-size: 0.875rem;
		line-height: 1.45;
	}

	.chat-md :global(:is(th, td)) {
		min-width: 2em;
		padding: 3px 7px;
		border: 1px solid var(--line);
		text-align: left;
		vertical-align: top;
		overflow-wrap: break-word;
	}

	.chat-md :global(th) {
		background: var(--surface-hover);
		color: var(--text);
		font-weight: 600;
	}

	.chat-md :global(hr) {
		border: none;
		border-top: 1px solid var(--line);
	}
</style>
