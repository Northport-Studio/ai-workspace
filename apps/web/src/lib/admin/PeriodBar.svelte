<script lang="ts">
	import type { Snippet } from "svelte";
	import { Segmented, Select } from "@yard/shared/ui";
	import { compareOptions, PERIODS } from "./insights.ts";

	interface Props {
		days: number;
		compare: "previous" | "year";
		onchange: (days: number, compare: "previous" | "year") => void;
		/** The dates both periods cover, once known. */
		range?: string;
		/** Before the period: other pickers of the page (Group by). */
		children?: Snippet;
	}

	let { days, compare, onchange, range, children }: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-[10px]" data-admin-period>
	{@render children?.()}
	<Segmented items={PERIODS} value={String(days)} onchange={(v) => onchange(Number(v), compare)} label="Period" />
	<span class="inline-flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		Compared with
		<Select size="sm" label="Compared with" hideLabel value={compare} options={compareOptions(days)} onchange={(v) => onchange(days, v as "previous" | "year")} />
	</span>
	<span class="flex-1"></span>
	{#if range}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-admin-range>{range}</span>{/if}
</div>
