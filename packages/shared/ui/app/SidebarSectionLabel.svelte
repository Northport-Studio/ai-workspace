<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Sentence-case heading, e.g. `Projects`. */
		label: string;
		trailing?: Snippet;
		/** With `ontoggle`: whether the section under the label is shown. */
		expanded?: boolean;
		/** Makes the label a button that folds the section under it. */
		ontoggle?: () => void;
	}

	let { label, trailing, expanded = false, ontoggle }: Props = $props();
</script>

<div class="flex items-center justify-between gap-2 px-[6px] pb-1 pt-2.5 text-small font-medium text-fg-muted">
	{#if ontoggle}
		<button type="button" aria-expanded={expanded} class="-mx-1 flex min-h-6 min-w-0 items-center gap-1 rounded-control border-none bg-transparent px-1 text-small font-medium text-fg-muted transition-colors duration-150 hover:text-fg" onclick={() => ontoggle()}>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} class="flex-none" />
			<span class="truncate">{label}</span>
		</button>
	{:else}
		<span class="truncate">{label}</span>
	{/if}
	{@render trailing?.()}
</div>
