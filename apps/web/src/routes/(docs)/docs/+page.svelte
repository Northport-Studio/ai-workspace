<script lang="ts">
	import { docPage, neighbours } from "#lib/docs/docs.ts";
	import DocsArticle from "#lib/docs/DocsArticle.svelte";

	const page = docPage("index")!;
</script>

<DocsArticle {page} {...neighbours("index")} />
