<script lang="ts">
	/*
	 * A Jupyter notebook of an example, read and never run: its cells and the outputs it was saved with. Markdown is
	 * rendered (sanitised), code highlighted, pictures drawn as images (an SVG too), and an HTML output only in the
	 * locked frame (no network, an opaque origin), never in the page.
	 */
	import { EmptyState, Icon, ViewFrame } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { highlightLines } from "#lib/code/highlight.ts";
	import { cellFileName, parseNotebook } from "./notebook.ts";

	interface Props {
		name: string;
		text: string;
		truncated?: boolean;
	}

	let { name, text, truncated = false }: Props = $props();

	const parsed = $derived(parseNotebook(text));
	let code = $state<Record<number, string[]>>({}); // ui-state: code cells once highlighted (async), by index

	$effect(() => {
		if (!parsed.ok) return;
		const { cells, language } = parsed.notebook;
		const file = cellFileName(language);
		let stale = false;
		cells.forEach((c, i) => {
			if (c.type !== "code" || !c.source) return;
			highlightLines(c.source, file).then((lines) => {
				if (!stale) code = { ...code, [i]: lines };
			});
		});
		return () => {
			stale = true;
			code = {};
		};
	});
</script>

<div class="nb" data-example-notebook>
	{#if !parsed.ok}
		<EmptyState size="sm" icon="notebook" title="{name} could not be read">{truncated ? "Only the head of the file was read, and it does not end as JSON." : parsed.error}</EmptyState>
	{:else}
		<p class="p-c3 p-sm note"><Icon name="shield-check" size={14} />Shown as saved: Yard does not run notebooks.</p>
		{#each parsed.notebook.cells as cell, i (i)}
			<section class={["cell", cell.type]} data-cell={cell.type}>
				{#if cell.type === "markdown"}
					<div class="md">{@html renderMarkdown(cell.source)}</div>
				{:else if cell.type === "raw"}
					<pre class="p-mono raw">{cell.source}</pre>
				{:else}
					<div class="in">
						<span class="count p-mono p-c3">[{cell.count ?? " "}]</span>
						<pre class="p-mono src">{#if code[i]}{#each code[i] as line, n (n)}{@html line}{"\n"}{/each}{:else}{cell.source}{/if}</pre>
					</div>
					{#each cell.outputs as out, j (j)}
						<div class="out" data-output={out.kind}>
							{#if out.kind === "text"}
								<pre class={["p-mono", out.stream === "stderr" && "err"]}>{out.text}</pre>
							{:else if out.kind === "image"}
								<img src={out.src} alt={out.alt} />
							{:else if out.kind === "html"}
								<ViewFrame html={out.html} network={[]} title="{name}: output of cell {i + 1}" height={200} />
							{:else if out.kind === "error"}
								<pre class="p-mono err"><strong>{out.name}</strong>{out.text ? `\n${out.text}` : ""}</pre>
							{:else}
								<p class="p-c3 p-sm">{out.why}</p>
							{/if}
						</div>
					{/each}
				{/if}
			</section>
		{/each}
		{#if parsed.notebook.more}<p class="p-c3 p-sm">{parsed.notebook.more} more cells are not shown.</p>{/if}
	{/if}
</div>

<style>
	.nb {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow: auto;
		min-height: 0;
	}
	.note {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0;
	}
	.cell {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-width: 0;
	}
	.md {
		max-width: 80ch;
		line-height: var(--lh);
		overflow-wrap: anywhere;
	}
	.md :global(:is(h1, h2, h3, h4)) {
		margin: var(--s2) 0 var(--s1);
		font-weight: var(--w-medium);
		line-height: 1.25;
	}
	.md :global(h1) {
		font-size: var(--text-xl);
	}
	.md :global(h2) {
		font-size: var(--text-lg);
	}
	.md :global(:is(p, ul, ol)) {
		margin: 0 0 var(--s2);
	}
	.md :global(code) {
		font-family: var(--font-mono);
		font-size: 0.92em;
		padding: 0 3px;
		border-radius: var(--r-1);
		background: var(--sunken);
	}
	.md :global(a) {
		color: var(--accent-text);
		text-decoration: underline;
	}
	.in {
		display: flex;
		gap: var(--s2);
		align-items: flex-start;
	}
	.count {
		flex: none;
		width: 4ch;
		font-size: var(--text-xs); /* tokens-allow: the cell's execution count is a count */
		padding-top: var(--s2);
		text-align: right;
	}
	pre {
		margin: 0;
		padding: var(--s2) var(--s3);
		border-radius: var(--r-2);
		font-size: var(--text-sm);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.src {
		flex: 1;
		min-width: 0;
		background: var(--sunken);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.out {
		margin-left: calc(4ch + var(--s2));
		min-width: 0;
	}
	.out img {
		max-width: 100%;
		border-radius: var(--r-2);
		background: var(--bg);
	}
	.err {
		color: var(--danger);
		background: var(--danger-soft);
	}
	.raw {
		color: var(--text-2);
	}
</style>
