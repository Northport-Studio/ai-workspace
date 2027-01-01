<script lang="ts">
	import { effectiveDate, type LegalDoc } from "./legal-docs.ts";
	import Seo from "./Seo.svelte";

	let { doc, path }: { doc: LegalDoc; path: string } = $props();
</script>

<Seo title="{doc.title}, Yard" description={doc.description} {path} />

<!-- The HTML comes from docs/legal at build time, rendered without raw HTML (legal-docs.ts). -->
<article class="p-site-article legal-article">
	<h1>{doc.title}</h1>
	<p class="legal-meta">Effective {effectiveDate(doc)}</p>

	{#if doc.summary.length}
		<div class="legal-summary">
			<p><strong>In short.</strong></p>
			<ul>
				{#each doc.summary as item}
					<li>{@html item}</li>
				{/each}
			</ul>
		</div>
	{/if}

	{@html doc.html}
</article>

<style>
	.legal-article {
		max-width: none;
	}
	.legal-meta {
		margin: 0 0 32px;
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.legal-summary {
		margin: 0 0 24px;
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: 0 0 0 1px var(--line);
		padding: 16px 20px;
	}
	.legal-summary :global(p:last-child),
	.legal-summary :global(ul:last-child) {
		margin-bottom: 0;
	}
	.legal-article :global(a) {
		color: var(--accent-text);
	}
	.legal-article :global(hr) {
		margin: 32px 0;
		border: none;
		border-top: 1px solid var(--line);
	}
</style>
