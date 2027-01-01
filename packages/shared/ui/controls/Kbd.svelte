<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** The key: V, H, Esc, ⌘A. */
		children?: Snippet;
		/** A chord drawn as one key cap each: `["⌘", "K"]`. */
		keys?: string[];
	}

	let { children, keys }: Props = $props();
</script>

<!-- Pane's key cap (.p-kbd): mono, a raised cap with a bottom edge. -->
{#if keys}
	<span class="y-kbd-chord">{#each keys as key, i (i)}<kbd class="p-kbd">{key}</kbd>{/each}</span>
{:else}
	<kbd class="p-kbd">{@render children?.()}</kbd>
{/if}

<style>
	.y-kbd-chord {
		display: inline-flex;
		gap: 2px;
	}
</style>
