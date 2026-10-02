<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<!-- Scrolls when the dialog is taller than the viewport; header and footer stay put. -->
<div class="flex min-h-0 flex-col gap-[12px] overflow-y-auto px-[20px] py-[10px]">
	{@render children()}
</div>
