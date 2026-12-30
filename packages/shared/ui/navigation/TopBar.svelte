<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Breadcrumbs, { type Crumb } from "./Breadcrumbs.svelte";

	/*
	 * Pane's TopBar (`.p-main-head`): the 44px head of the main area, with the page's title or its breadcrumbs, then
	 * `lead` (filters, a view switch) and `actions` at the end. Ask goes last in `actions`.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "children"> {
		title?: string;
		crumbs?: Crumb[];
		lead?: Snippet;
		actions?: Snippet;
	}

	let { title, crumbs, lead, actions, class: klass, ...rest }: Props = $props();
</script>

<div {...rest} class={["p-main-head", klass]}>
	{#if crumbs}
		<Breadcrumbs items={crumbs} />
	{:else if title}
		<h1 class="p-main-title">{title}</h1>
	{/if}
	{@render lead?.()}
	{#if actions}<div class="p-main-actions">{@render actions()}</div>{/if}
</div>

<style>
	h1.p-main-title {
		margin: 0;
	}
</style>
