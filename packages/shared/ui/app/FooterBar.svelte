<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		left?: Snippet;
		right?: Snippet;
	}

	let { left, right }: Props = $props();
</script>

<!-- `relative` so the history and save popovers can anchor to the bar. Its top border is transparent on stone: the colour change is the edge, and the bar keeps its height. -->
<footer class="relative box-content flex h-[32px] flex-none pb-[var(--safe-bottom)] max-sm:h-[43px] items-center gap-[6px] whitespace-nowrap border-t border-transparent bg-bg px-[10px] text-small text-fg-muted frame-stone" data-no-clip="footer" data-tap-region="footer">
	{@render left?.()}
	<div class="flex-1"></div>
	{@render right?.()}
</footer>
