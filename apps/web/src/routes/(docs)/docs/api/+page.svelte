<script lang="ts">
	import ApiReference from "#lib/docs/ApiReference.svelte";
	import DocsArticle from "#lib/docs/DocsArticle.svelte";

	let { data } = $props();

	const headings = $derived([...data.page.headings, ...data.groups.map((g) => ({ id: g.id, text: g.title, level: 2 as const })), { id: "errors", text: "Errors", level: 2 as const }, { id: "schemas", text: "Schemas", level: 2 as const }]);
</script>

<DocsArticle page={data.page} prev={data.prev} next={data.next} backlinks={data.backlinks} {headings}>
	{#snippet after()}
		<ApiReference groups={data.groups} schemas={data.schemas} errorFields={data.errorFields} />
	{/snippet}
</DocsArticle>
