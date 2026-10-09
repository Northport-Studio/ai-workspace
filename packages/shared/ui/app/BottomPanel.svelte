<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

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

<section class="box-content flex flex-none flex-col border-t border-line bg-bg" style="height:{height}px">
	<div class="flex flex-none items-center gap-[2px] border-b border-line px-[8px] py-[5px]">
		{@render tabs?.()}
		<div class="flex-1"></div>
		<IconButton label="Close panel" size={28} onclick={() => onclose()}><Icon name="close" size={16} /></IconButton>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto">
		{@render children()}
	</div>
</section>
