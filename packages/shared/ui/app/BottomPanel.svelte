<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** Panel height in px. */
		height?: number;
		onclose: () => void;
		/** Header row content: the panel's title and, for the terminal, its tabs. */
		tabs?: Snippet;
		children: Snippet;
	}

	let { height = 230, onclose, tabs, children }: Props = $props();
</script>

<section class="flex min-h-0 flex-none flex-col border-t border-line bg-bg" style:height="{height}px" data-bottom-panel>
	<div class="flex flex-none items-center gap-[2px] border-b border-line px-2 py-1">
		{@render tabs?.()}
		<div class="min-w-0 flex-1"></div>
		<span class="flex flex-none" data-panel-close><IconButton label="Close panel" size={28} onclick={() => onclose()}><Icon name="close" size={16} /></IconButton></span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto">
		{@render children()}
	</div>
</section>
