<script lang="ts">
	import { effectiveDate, type LegalDoc } from "./legal-docs.ts";
	import Seo from "./Seo.svelte";
	import "#lib/docs/prose.css";

	let { doc, path }: { doc: LegalDoc; path: string } = $props();
</script>

<Seo title="{doc.title}, Yard" description={doc.description} {path} />

<!-- The HTML comes from docs/legal at build time, rendered without raw HTML (legal-docs.ts). -->
<article class="prose">
	<h1>{doc.title}</h1>
	<p class="meta">Effective {effectiveDate(doc)}</p>

	{#if doc.summary.length}
		<div class="summary">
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
