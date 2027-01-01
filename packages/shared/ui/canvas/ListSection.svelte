<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Repositories", "Notes and files". */
		label: string;
		/** What it holds, after the label: "2", or "1 group, 3 blocks". */
		count?: string | number;
		/** The rows are shown. */
		open: boolean;
		ontoggle: () => void;
		/** At the right end of the heading: one action for the section ("Add a repository"). */
		action?: Snippet;
		/** The rows: `ListRow`s. */
		children: Snippet;
		data?: Record<string, string>;
		/**
		 * The rows are tree items (`ListRow`s of a `BoardList`): the rows' box is their tree, named by the heading. Tree
		 * items must sit in a tree with nothing but groups between, and the section itself is a region.
		 */
		tree?: boolean;
	}

	let { label, count, open, ontoggle, action, children, data = {}, tree = false }: Props = $props();
	const uid = $props.id();
</script>

<!-- One collapsible section of a list of blocks: a heading that folds it, and its rows under hairlines. -->
<section class="flex flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" aria-labelledby="{uid}-label" data-list-section data-open={open ? "true" : "false"} {...data}>
	<div class={["flex min-h-11 items-center gap-2 bg-(--panel) pl-1 pr-2", open && "border-b border-line"]}>
		<button type="button" id="{uid}-label" aria-expanded={open} aria-controls={open ? `${uid}-rows` : undefined} class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-md)/(--lh) text-fg" data-list-section-toggle onclick={() => ontoggle()}>
			<Icon name={open ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-(--text-2)" />
			<span class="truncate font-semibold">{label}</span>
			{#if count !== undefined && count !== ""}<span class="flex-none font-normal text-(--text-2)" data-list-section-count>{count}</span>{/if}
		</button>
		{#if action}<span class="flex flex-none items-center">{@render action()}</span>{/if}
	</div>
	{#if open}
		<div id="{uid}-rows" role={tree ? "tree" : "group"} aria-multiselectable={tree ? "true" : undefined} aria-labelledby="{uid}-label" class="flex flex-col divide-y divide-line">{@render children()}</div>
	{/if}
</section>
