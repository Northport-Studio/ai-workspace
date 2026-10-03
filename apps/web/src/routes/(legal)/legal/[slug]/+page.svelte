<script lang="ts">
	import LegalArticle from "#lib/marketing/LegalArticle.svelte";

	let { data } = $props();
</script>

<LegalArticle doc={data.doc} path="/legal/{data.doc.slug}" />
