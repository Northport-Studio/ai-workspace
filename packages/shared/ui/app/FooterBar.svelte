<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		left?: Snippet;
		right?: Snippet;
	}

	let { left, right }: Props = $props();
</script>

<!-- `relative` so the history and save popovers can anchor to the bar. -->
<footer class="relative flex h-[32px] flex-none items-center gap-[6px] whitespace-nowrap border-t border-line-faint bg-bg-deep px-[10px] font-mono text-[11px] text-fg-4">
	{@render left?.()}
	<div class="flex-1"></div>
	{@render right?.()}
</footer>
