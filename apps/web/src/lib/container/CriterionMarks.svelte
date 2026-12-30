<script lang="ts">
	/*
	 * What a criterion's marks in spec.md say, beside it: its area (when the list is not grouped by it), its priority
	 * (Must, Should, Nice to have) and its #tags. Drawn as small badges, priority coloured.
	 */
	import type { CriterionPriority } from "@yard/shared";

	interface Props {
		priority: CriterionPriority;
		area?: string | null;
		tags?: string[];
		/** Show the priority badge: a spec that does not rank its criteria leaves it out. */
		ranked?: boolean;
	}

	let { priority, area = null, tags = [], ranked = true }: Props = $props();
</script>

<script lang="ts" module>
	export const PRIORITY_LABEL = { must: "Must", should: "Should", nice: "Nice to have" } as const;
	export const PRIORITY_TONE = {
		must: "border-transparent bg-danger-bg text-danger-text",
		should: "border-transparent bg-info-bg text-info-text",
		nice: "border-line bg-bg-subtle text-(--text-2)",
	} as const;
	export const BADGE = "inline-flex h-6 flex-none items-center whitespace-nowrap rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh) font-medium";
</script>

{#if area || ranked || tags.length}
	<span class="flex flex-none flex-wrap justify-end gap-1 pt-0.5 max-sm:justify-start" data-criterion-marks>
		{#if area}<span class="{BADGE} border-line bg-bg-subtle font-normal text-(--text-2)">{area}</span>{/if}
		{#if ranked}<span class="{BADGE} {PRIORITY_TONE[priority]}" data-criterion-priority={priority}>{PRIORITY_LABEL[priority]}</span>{/if}
		{#each tags as tag (tag)}<span class="{BADGE} border-line bg-bg-subtle font-normal text-(--text-2)" data-criterion-tag={tag}>#{tag}</span>{/each}
	</span>
{/if}
