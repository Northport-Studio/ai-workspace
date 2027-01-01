<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
		/** The group's name: "In progress", "Today". */
		label: string;
		/** How many rows it holds, after the name in the quiet colour. */
		count?: number;
		/** At the end of the head: an add button, a fold toggle. */
		trailing?: Snippet;
	}

	let { label, count, trailing, class: cls, ...rest }: Props = $props();
</script>

<div role="presentation" {...rest} class={["p-group-head", cls]}>
	<span class="min-w-0 truncate">{label}</span>{#if count !== undefined}<span class="p-c3">{count}</span>{/if}
	{#if trailing}<span class="ml-auto flex items-center gap-1">{@render trailing()}</span>{/if}
</div>
