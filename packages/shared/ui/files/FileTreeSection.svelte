<script lang="ts">
	/*
	 * One headed part of a files column: "Workspace files", "Repositories 3".
	 * The tree under the heading, or a line saying why there is none, is its content.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		/** How many things the part lists, after the title. */
		count?: number;
		children: Snippet;
	}

	let { title, count, children }: Props = $props();
</script>

<section class="flex min-w-0 flex-none flex-col gap-0.5" aria-label={title} data-file-section>
	<h2 class="m-0 flex min-h-8 items-center gap-2 px-2 pt-2 font-sans text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">
		<span class="min-w-0 flex-1 truncate">{title}</span>
		{#if count !== undefined}<span class="flex-none font-normal">{count}</span>{/if}
	</h2>
	{@render children()}
</section>
