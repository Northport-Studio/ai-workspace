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
	}

	let { plans, note }: Props = $props();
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
				{#each plans as plan, i (plan.id)}
					<tr class={cx("border-b border-line align-top", i === 0 && "bg-bg-subtle")} data-plan={plan.id}>
						<th scope="row" class="px-3 py-4 text-body font-semibold text-fg"><span class="whitespace-nowrap">{plan.name}</span><span class="block text-small font-normal text-fg-muted sm:hidden">{plan.summary}</span></th>
						<td class="px-3 py-4 text-body text-fg max-sm:hidden">{plan.summary}</td>
						<td class="whitespace-nowrap px-3 py-4"><span class="font-semibold text-fg sm:text-h3">{plan.monthly}</span>{#if !plan.free}<span class="text-small text-fg-muted max-sm:block">{" / month"}</span>{/if}</td>
						<td class="whitespace-nowrap px-3 py-4"><span class="font-semibold text-fg sm:text-h3">{plan.yearly}</span><span class="text-small text-fg-muted max-sm:block">{plan.free ? " free forever" : " / year"}</span></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if note}<p class="m-0 text-small text-fg-muted">{note}</p>{/if}
</div>
