<script lang="ts" module>
	export interface PlanTableRow {
		id: string;
		name: string;
		/** Who it is for. */
		summary: string;
		/** "€9.99", "€0". */
		monthly: string;
		yearly: string;
		/** A free plan reads "free forever" instead of a period. */
		free?: boolean;
	}
</script>

<script lang="ts">
	/* The plans as one table, smallest (and free) first: no grid of identical cards. */
	import { cx } from "../cx.ts";

	interface Props {
		plans: PlanTableRow[];
		/** Under the table: what the prices include. */
		note?: string;
		/** When the plans last changed: "Prices updated 13 Oct 2026". */
		updated?: string | null;
		/** Shown in place of the rows while there are none (loading, or the API could not be reached). */
		empty?: string;
	}

	let { plans, note, updated, empty = "Loading the plans…" }: Props = $props();
</script>

<div class="flex flex-col gap-3" data-plan-table>
	<div class="overflow-x-auto">
		<table class="w-full border-collapse text-left">
			<thead>
				<tr class="border-b border-line text-small text-fg-muted">
					<th scope="col" class="px-3 py-2 font-medium">Plan</th>
					<th scope="col" class="px-3 py-2 font-medium max-sm:hidden">Who it is for</th>
					<th scope="col" class="px-3 py-2 font-medium">Monthly</th>
					<th scope="col" class="px-3 py-2 font-medium">Yearly<span class="max-sm:hidden">, 2 months free</span></th>
				</tr>
			</thead>
			<tbody>
				{#if plans.length === 0}
					<tr class="border-b border-line"><td colspan="4" class="px-3 py-4 text-body text-fg-muted" data-plan-table-empty>{empty}</td></tr>
				{/if}
				{#each plans as plan, i (plan.id)}
					<tr class={cx("border-b border-line align-top", i === 0 && "bg-bg-subtle")} data-plan={plan.id}>
						<th scope="row" class="px-3 py-4 text-body font-semibold text-fg"><span class="whitespace-nowrap">{plan.name}</span><span class="block text-small font-normal text-fg-muted sm:hidden">{plan.summary}</span></th>
						<td class="px-3 py-4 text-body text-fg max-sm:hidden">{plan.summary}</td>
						<td class="whitespace-nowrap px-3 py-4"><span class="font-semibold text-fg sm:text-h3">{plan.monthly}</span>{#if !plan.free}<span class="text-small text-fg-muted max-sm:block">{" / seat / month"}</span>{/if}</td>
						<td class="whitespace-nowrap px-3 py-4"><span class="font-semibold text-fg sm:text-h3">{plan.yearly}</span><span class="text-small text-fg-muted max-sm:block">{plan.free ? " free forever" : " / seat / year"}</span></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if note || updated}<p class="m-0 text-small text-fg-muted">{#if updated}<span data-plan-table-updated>{updated}.</span>{/if}{#if note && updated}{" "}{/if}{note ?? ""}</p>{/if}
</div>
