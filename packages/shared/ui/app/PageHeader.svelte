<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		title: string;
		description?: string;
		/** Primary action on the right, e.g. `+ New workspace`. */
		action?: Snippet;
	}

	let { title, description, action }: Props = $props();
</script>

<div class="flex flex-wrap items-end gap-[14px]">
	<div class="flex min-w-[240px] flex-1 flex-col gap-[6px]">
		<h1 class="m-0 text-h2 font-semibold text-fg">{title}</h1>
		{#if description}<p class="m-0 max-w-[620px] text-small text-fg-muted">{description}</p>{/if}
	</div>
	{@render action?.()}
</div>
