<script lang="ts">
	import DocsArticle from "#lib/docs/DocsArticle.svelte";

	let { data } = $props();
</script>

<DocsArticle page={data.page} prev={data.prev} next={data.next} backlinks={data.backlinks} />
