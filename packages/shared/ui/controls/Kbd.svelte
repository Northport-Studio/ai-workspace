<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** The key: V, H, Esc, ⌘A. */
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<kbd class="font-mono text-small leading-none text-fg-muted">{@render children()}</kbd>
