<script lang="ts">
	import type { Snippet } from "svelte";
	import { platformKeys } from "../keys.ts";

	interface Props {
		/** The key: V, H, Esc, ⌘A. */
		children?: Snippet;
		/** A chord drawn as one key cap each: `["⌘", "K"]`. */
		keys?: string[];
	}

	let { children, keys }: Props = $props();
	const caps = $derived(keys?.flatMap((key) => platformKeys(key).split(" ")));
</script>

<!-- Pane's key cap (.p-kbd): mono, a raised cap with a bottom edge. -->
{#if caps}
	<span class="y-kbd-chord">{#each caps as key, i (i)}<kbd class="p-kbd">{key}</kbd>{/each}</span>
{:else}
	<kbd class="p-kbd">{@render children?.()}</kbd>
{/if}

<style>
	.y-kbd-chord {
		display: inline-flex;
		gap: 2px;
	}
</style>
