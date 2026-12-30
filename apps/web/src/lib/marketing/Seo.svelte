<script lang="ts">
	import { SITE } from "./content.ts";
	import { canonicalUrl, jsonLdHtml } from "./seo.ts";

	interface Props {
		title: string;
		description: string;
		/** Path of this page on the public site, e.g. `/privacy`. */
		path: string;
		/** schema.org objects describing the page, emitted as JSON-LD. */
		schema?: Record<string, unknown>[];
	}

	let { title, description, path, schema = [] }: Props = $props();

	const url = $derived(canonicalUrl(path));
	const jsonLd = $derived(jsonLdHtml(schema));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={url} />
	<meta name="robots" content="index, follow" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={SITE.name} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={url} />
	<meta property="og:image" content={SITE.image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="Yard: every project linked, with agents that run where you do" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={SITE.image} />
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html jsonLd}
</svelte:head>
