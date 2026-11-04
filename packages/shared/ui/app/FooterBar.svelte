<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		left?: Snippet;
		right?: Snippet;
	}

	let { left, right }: Props = $props();
</script>

<!-- The slim bar under the work: `relative` so its popovers can hang from it. A phone gets finger-sized buttons, and room for the home indicator. -->
<footer class="relative box-content flex h-7 min-w-0 flex-none items-center gap-1 whitespace-nowrap border-t border-line bg-bg-subtle px-1.5 pb-[var(--safe-bottom)] text-small text-fg-muted max-sm:h-11" data-footer-bar data-no-clip="footer" data-tap-region="footer">
	{@render left?.()}
	<div class="min-w-0 flex-1"></div>
	{@render right?.()}
</footer>
