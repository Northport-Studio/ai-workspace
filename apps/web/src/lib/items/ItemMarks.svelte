<script lang="ts">
	/*
	 * What an item is marked with, the same on a list row (ItemRow) and a board card (ItemsBoard): the items its merge
	 * waits on (Pane `.wk-blocked`, the first key and "+N") and its labels. Renders nothing when it has neither. A row
	 * has a column for the labels, so it asks for one kind at a time (`show`) and for the first few labels (`max`).
	 */
	import type { ItemSummary } from "@yard/shared/contract";
	import { Icon, LabelTag } from "@yard/shared/ui";
	import { labelColor } from "./format.ts";

	interface Props {
		item: Pick<ItemSummary, "blockedBy" | "labels">;
		show?: "all" | "blocked" | "labels";
		/** At most this many labels, then "+N". */
		max?: number;
	}

	let { item, show = "all", max = Infinity }: Props = $props();

	const labels = $derived(show === "blocked" ? [] : (item.labels ?? []));
</script>

{#if show !== "labels" && item.blockedBy?.length}
	{@const keys = item.blockedBy.map((b) => b.key).join(", ")}
	<span class="wk-blocked" title={`Merge waits on ${keys}`} data-item-row-blocked><Icon name="circle-slash" size={12} /><span class="blocked-key">{item.blockedBy[0]!.key}</span>{#if item.blockedBy.length > 1}<span class="p-c3">+{item.blockedBy.length - 1}</span>{/if}</span>
{/if}
{#each labels.slice(0, max) as l (l.id)}<LabelTag color={labelColor(l.color)} class="label"><span class="label-text">{l.name}</span></LabelTag>{/each}
{#if labels.length > max}<span class="more p-c3">+{labels.length - max}</span>{/if}
