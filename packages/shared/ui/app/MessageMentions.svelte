<script lang="ts" module>
	import type { MentionChipProps } from "../mention-chip.ts";

	export interface MentionChipGroup {
		id: string;
		/** "Docs", "Files". */
		label: string;
		chips: MentionChipProps[];
	}
</script>

<script lang="ts">
	/*
	 * What a message was sent with, under its bubble: a chip per thing, grouped by kind (docs, blocks, repositories,
	 * monitors, files). With two or more groups each says what it holds; past `max` chips the rest wait behind "+N more".
	 */
	import MentionChip from "./MentionChip.svelte";

	interface Props {
		groups: MentionChipGroup[];
		/** Chips shown before "+N more". */
		max?: number;
		/** Drawn on the left (an agent's message) instead of under the person's bubble on the right. */
		align?: "start" | "end";
	}

	let { groups, max = 6, align = "end" }: Props = $props();

	/** "+N more" was pressed: every chip shows. A view's own state, not data. */
	let expanded = $state(false);

	const total = $derived(groups.reduce((sum, group) => sum + group.chips.length, 0));
	const labelled = $derived(groups.length >= 2);
	/** The groups with only the chips that fit before "+N more". */
	const shown = $derived.by(() => {
		if (expanded || total <= max) return groups;
		let left = max;
		const out: MentionChipGroup[] = [];
		for (const group of groups) {
			if (left <= 0) break;
			out.push({ ...group, chips: group.chips.slice(0, left) });
			left -= group.chips.length;
		}
		return out;
	});
	const hidden = $derived(expanded ? 0 : Math.max(0, total - max));
</script>

{#if total > 0}
	<div class="flex max-w-full flex-wrap items-center gap-x-[10px] gap-y-[4px] {align === 'end' ? 'justify-end pr-0.5' : ''}" data-message-mentions>
		{#each shown as group (group.id)}
			<span class="inline-flex min-w-0 max-w-full flex-wrap items-center gap-[4px] {align === 'end' ? 'justify-end' : ''}" role="group" aria-label={group.label} data-mention-group={group.id}>
				{#if labelled}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{group.label}</span>{/if}
				{#each group.chips as chip (chip.key)}<MentionChip {chip} />{/each}
			</span>
		{/each}
		{#if hidden > 0}
			<button type="button" class="inline-flex h-6 items-center rounded-(--r-2) border border-line-strong bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) transition-colors duration-100 hover:bg-(--hover) hover:text-fg" aria-expanded="false" onclick={() => (expanded = true)} data-mentions-more>+{hidden} more</button>
		{/if}
	</div>
{/if}
