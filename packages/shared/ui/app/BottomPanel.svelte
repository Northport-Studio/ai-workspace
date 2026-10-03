<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Panel height in px. */
		height?: number;
		onclose: () => void;
		/** Header row content: the Terminal / Git tabs. */
		tabs?: Snippet;
		children: Snippet;
	}

	let { height = 230, onclose, tabs, children }: Props = $props();
</script>

<section class="box-content flex flex-none flex-col border-t border-line bg-bg-deep" style="height:{height}px">
	<div class="flex flex-none items-center gap-[2px] border-b border-line-dim px-[8px] py-[5px]">
		{@render tabs?.()}
		<div class="flex-1"></div>
		<button type="button" aria-label="Close panel" title="Close panel" onclick={onclose} class="border-none bg-transparent px-[6px] py-[1px] text-[14px] text-fg-4 hover:text-fg">×</button>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto">
		{@render children()}
	</div>
</section>
