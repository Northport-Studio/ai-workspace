<script lang="ts">
	/* Northport Studio (O45), the story the marketing site's "Stories" links to: the seed site of the Client website
	   project template, shown as it ships. The page is templates/client-website itself (its markup, brand layer and
	   script), not a copy, so the sample and the template cannot drift apart. Its enquiry form has no project behind it
	   here and only shows what it would send. */
	import { onMount } from "svelte";
	import sprite from "../../../../../../packages/pane/assets/icons/icons.svg?url";
	import { YARD_MARK } from "#lib/site/mark.ts";
	import { templateBody, templateTitle } from "#lib/site/northport.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import html from "../../../../../../templates/client-website/index.html?raw";
	import { start } from "../../../../../../templates/client-website/site.js";
	import "../../../../../../templates/client-website/brand.css";

	const body = templateBody(html, { sprite, yardMark: YARD_MARK }).replace('href="https://useyard.app"', 'href="/"');
	const title = templateTitle(html);

	let root: HTMLDivElement;
	onMount(() => start(root, { ontheme: () => appearance.setTheme(appearance.resolved === "dark" ? "light" : "dark") }));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content="A sample studio site built from Yard's Client website template." />
</svelte:head>

<div class="p-site np-site" data-page="stories-northport" bind:this={root}>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- the template's own markup from the repository, no user input -->
	{@html body}
</div>
