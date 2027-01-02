<script lang="ts">
	/*
	 * One doc on the Docs home: a card with a small picture of its opening over its name, who made it and when it
	 * changed, or the same as a row of a list. The whole card is its link; a right-click opens its menu. Stateless.
	 */
	import { Avatar, ContextMenu, type ContextMenuItem, Icon } from "@yard/shared/ui";
	import InlineRename from "#lib/files/InlineRename.svelte";
	import type { DocRow } from "./docs.svelte.ts";
	import { previewLines, previewText } from "./doc-preview.ts";

	interface Props {
		doc: DocRow;
		href: string;
		layout: "grid" | "list";
		/** "2h", "3d". */
		updated: string;
		starred: boolean;
		/** Its project, where docs of several are together. */
		project?: string;
		menu: ContextMenuItem[];
		onmenu: (id: string) => void;
		renaming?: boolean;
		onrename: (title: string) => void;
		oncancelrename: () => void;
	}

	let { doc, href, layout, updated, starred, project, menu, onmenu, renaming = false, onrename, oncancelrename }: Props = $props();

	const lines = $derived(layout === "grid" ? previewLines(doc.excerpt ?? "", doc.title) : []);
	const icon = $derived(doc.broken ? "circle-alert" : doc.research ? "book-open" : "file-text");
	const when = $derived(!updated ? "" : updated === "now" ? "Just now" : /^\d+[a-z]+$/i.test(updated) ? `${updated} ago` : updated);
</script>

{#snippet name()}
	{#if renaming}
		<span class="title"><InlineRename name={doc.title} dir onsubmit={onrename} oncancel={oncancelrename} /></span>
	{:else}
		<a class="title link" {href}>{doc.title}</a>
	{/if}
{/snippet}

{#snippet by()}
	{#if doc.author}
		<span class="by">
			{#if doc.author.kind === "agent"}<Icon name="bot" size={14} />{:else}<Avatar name={doc.author.name} seed={doc.author.id ?? undefined} size={16} />{/if}
			<span class="p-ell">{doc.author.name}</span>
		</span>
	{:else if doc.madeBy}
		<span class="by"><Icon name="bot" size={14} /><span class="p-ell">{doc.madeBy}</span></span>
	{/if}
{/snippet}

<ContextMenu items={menu} label="{doc.title} actions" onselect={onmenu} class={layout === "grid" ? "p-card doc-card" : "doc-line"} data-doc-card={doc.docId}>
	{#if layout === "grid"}
		<div class="page" aria-hidden="true">
			{#each lines as line, n (n)}
				<p class={line.kind} class:done={line.done}>{#if line.kind === "todo"}<span class="box"></span>{:else if line.kind === "bullet"}<span class="mark"></span>{/if}<span class="words">{line.text}</span></p>
			{:else}
				<p class="blank">{doc.broken ? "This doc's file could not be read" : doc.excerpt === null ? "Open it to read it" : "Nothing written yet"}</p>
			{/each}
		</div>
		<div class="foot">
			<div class="head"><Icon name={icon} size={16} class="p-c3" />{@render name()}{#if starred}<Icon name="star" size={14} class="star" />{/if}</div>
			<div class="meta">{@render by()}{#if project}<span class="p-ell">{project}</span>{/if}{#if when}<span class="when">{when}</span>{/if}</div>
		</div>
	{:else}
		<Icon name={icon} size={16} class="p-c3" />
		<span class="main">{@render name()}<span class="text p-ell">{previewText(doc.excerpt ?? "", doc.title)}</span></span>
		{#if starred}<Icon name="star" size={14} class="star" />{/if}
		<span class="meta">{#if project}<span class="p-ell project">{project}</span>{/if}{@render by()}<span class="when">{when}</span></span>
	{/if}
</ContextMenu>

<style>
	:global(.doc-card),
	:global(.doc-line) {
		position: relative;
		transition: box-shadow var(--dur-1, 120ms);
	}
	:global(.doc-card) {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		content-visibility: auto;
		contain-intrinsic-size: auto 204px;
	}
	:global(.doc-card:hover),
	:global(.doc-card.is-context) {
		box-shadow: var(--shadow-2);
	}
	/* The name's link covers the card: one thing to press, one stop for the keyboard. */
	.link::after {
		content: "";
		position: absolute;
		inset: 0;
	}
	.link:focus-visible {
		outline: none;
	}
	.link:focus-visible::after {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
		border-radius: var(--r-3);
	}
	.title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		color: var(--text);
		font-weight: 500;
		text-decoration: none;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.page {
		height: 132px;
		padding: var(--s3) var(--s4) 0;
		overflow: hidden;
		background: var(--bg);
		color: var(--text-2);
		/* tokens-allow: a miniature of the page, not text to read */
		font-size: calc(var(--text-sm) * 0.8);
		line-height: 15px;
		/* tokens-allow: fades the miniature out; the surface itself is flat */
		mask-image: linear-gradient(to bottom, black 65%, transparent);
	}
	.page p {
		display: flex;
		gap: 5px;
		margin: 0 0 3px;
	}
	.words {
		display: -webkit-box;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		line-clamp: 3;
		-webkit-line-clamp: 3;
	}
	.page .heading {
		margin-top: 2px;
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.page .quote {
		padding-left: 6px;
		border-left: 2px solid var(--line);
	}
	.page .code {
		margin: 0;
		color: var(--text-3);
		font-family: var(--font-mono);
		white-space: pre;
	}
	.page .blank {
		color: var(--text-3);
	}
	.page .done .words {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.box {
		flex: none;
		width: 8px;
		height: 8px;
		margin-top: 3px;
		border: 1px solid var(--text-3);
		border-radius: 1px; /* tokens-allow: a checkbox in the miniature */
	}
	.done .box {
		background: var(--accent);
		border-color: var(--accent);
	}
	.mark {
		flex: none;
		width: 3px;
		height: 3px;
		margin: 6px 2px 0;
		border-radius: 50%;
		background: var(--text-3);
	}
	.foot {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: var(--s3) var(--s3) var(--s3);
		border-top: 1px solid var(--line);
	}
	.head,
	.meta,
	.by {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.meta {
		min-height: 18px;
		gap: var(--s2);
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	.when {
		flex: none;
		margin-left: auto;
		white-space: nowrap;
	}
	:global(.doc-line) {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 52px;
		padding: var(--s2) var(--s3);
		border-radius: var(--r-2);
	}
	:global(.doc-line + .doc-line) {
		box-shadow: 0 -1px 0 var(--line);
	}
	:global(.doc-line:hover),
	:global(.doc-line.is-context) {
		background: var(--hover);
	}
	.main {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.text {
		min-height: 18px;
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	:global(.doc-line) .meta {
		flex: none;
		justify-content: flex-end;
	}
	:global(.doc-line) .by,
	.project {
		max-width: 140px;
	}
	:global(.doc-line) .when {
		width: 64px;
		margin: 0;
		text-align: right;
	}
	:global(.doc-card .star),
	:global(.doc-line .star) {
		flex: none;
		color: var(--warning-text);
	}
	@media (max-width: 767px) {
		:global(.doc-line) .by,
		.project {
			display: none;
		}
	}
</style>
