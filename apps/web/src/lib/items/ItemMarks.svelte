<script lang="ts">
	/*
	 * What an item is marked with, the same on a list row (ItemRow) and a board card (ItemsBoard): the items its merge
	 * waits on (Pane `.wk-blocked`, the first key and "+N") and its labels. Renders nothing when it has neither.
	 */
	import type { ItemSummary } from "@yard/shared/contract";
	import { Icon, LabelTag } from "@yard/shared/ui";
	import { labelColor } from "./format.ts";

	interface Props {
		item: Pick<ItemSummary, "blockedBy" | "labels">;
	}

	let { item }: Props = $props();
</script>

{#if item.blockedBy?.length}
	{@const keys = item.blockedBy.map((b) => b.key).join(", ")}
	<span class="wk-blocked" title={`Merge waits on ${keys}`} data-item-row-blocked><Icon name="circle-slash" size={12} />{item.blockedBy[0]!.key}{#if item.blockedBy.length > 1}<span class="p-c3">+{item.blockedBy.length - 1}</span>{/if}</span>
{/if}
{#each item.labels ?? [] as l (l.id)}<LabelTag color={labelColor(l.color)} class="label">{l.name}</LabelTag>{/each}
