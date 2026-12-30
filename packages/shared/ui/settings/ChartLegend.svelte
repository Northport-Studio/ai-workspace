<script lang="ts" module>
	import type { ChartTone } from "./chart-tones.ts";

	export interface LegendItem {
		label: string;
		tone: ChartTone;
		/** `dot` for areas and columns, `line` for a line, `dashed` for the period before. */
		mark?: "dot" | "line" | "dashed";
	}
</script>

<script lang="ts">
	import { BG } from "./chart-tones.ts";

	let { items }: { items: LegendItem[] } = $props();
</script>

<ul class="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chart-legend>
	{#each items as item (item.label)}
		<li class="inline-flex min-w-0 items-center gap-1.5">
			{#if item.mark === "dashed"}
				<span class="inline-block w-4 flex-none border-t-2 border-dashed border-(--track)" aria-hidden="true"></span>
			{:else if item.mark === "line"}
				<span class="inline-block h-0.5 w-4 flex-none rounded-full {BG[item.tone]}" aria-hidden="true"></span>
			{:else}
				<span class="inline-block size-2.5 flex-none rounded-full {BG[item.tone]}" aria-hidden="true"></span>
			{/if}
			<span class="min-w-0 truncate">{item.label}</span>
		</li>
	{/each}
</ul>
