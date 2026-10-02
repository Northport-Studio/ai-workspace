<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		/** Caps label, e.g. `CONTAINERS · 2`. */
		label: string;
		trailing?: Snippet;
	}

	let { label, trailing }: Props = $props();
</script>

<div class="flex items-center justify-between px-[6px] pb-[4px] pt-[10px] font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">
	<span class="truncate uppercase">{label}</span>
	{@render trailing?.()}
</div>
