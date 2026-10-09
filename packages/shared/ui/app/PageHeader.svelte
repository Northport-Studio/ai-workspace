<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		description?: string;
		/** Actions on the right, e.g. `New workspace`. */
		action?: Snippet;
		/** A smaller (h2) title, for headers inside a page. */
		compact?: boolean;
	}

	let { title, description, action, compact = false }: Props = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-4">
	<div class="flex min-w-[240px] flex-1 flex-col gap-1">
		<h1 class={compact ? "m-0 text-h2 font-semibold text-fg" : "m-0 text-h1 font-semibold text-fg"}>{title}</h1>
		{#if description}<p class="m-0 max-w-[72ch] text-body text-fg-muted">{description}</p>{/if}
	</div>
	{#if action}<div class="flex flex-none flex-wrap items-center gap-2">{@render action()}</div>{/if}
</div>
