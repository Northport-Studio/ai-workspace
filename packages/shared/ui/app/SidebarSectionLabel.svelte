<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Caps label, e.g. `PROJECTS · 2`. */
		label: string;
		trailing?: Snippet;
		/** With `ontoggle`: whether the section under the label is shown. */
		expanded?: boolean;
		/** Makes the label a button that folds the section under it. */
		ontoggle?: () => void;
	}

	let { label, trailing, expanded = false, ontoggle }: Props = $props();
</script>

<div class="flex items-center justify-between px-[6px] pb-[4px] pt-[10px] font-mono text-small font-medium text-fg-muted">
	{#if ontoggle}
		<button type="button" aria-expanded={expanded} class="-mx-[4px] flex min-w-0 items-center gap-[5px] rounded-control border-none bg-transparent px-[4px] py-[2px] font-mono text-small font-medium text-fg-muted transition-colors duration-100 hover:text-fg" onclick={() => ontoggle()}>
			<span class="w-[7px] flex-none text-small" aria-hidden="true">{expanded ? "▾" : "▸"}</span>
			<span class="truncate">{label}</span>
		</button>
	{:else}
		<span class="truncate">{label}</span>
	{/if}
	{@render trailing?.()}
</div>
