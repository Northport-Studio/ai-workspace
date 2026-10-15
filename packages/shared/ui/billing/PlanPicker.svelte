<script lang="ts" module>
	export interface PlanChoice {
		id: string;
		name: string;
		/** "Up to 5 people. Fits your 3." */
		description: string;
		/** "€99.90". */
		price: string;
		/** "/ year", "/ month"; empty for a free plan. */
		per: string;
		/** A second line under the price: "€8.33 a month". */
		perMonth?: string;
		current?: boolean;
		/** Too few seats for the people who edit now: why, in words. */
		tooSmall?: string;
		/** It cannot be bought here yet ("Payments are not set up yet"): shown instead of the price's second line. */
		unavailable?: string;
	}
</script>

<script lang="ts">
	/* Choosing a plan in Settings → Billing: one radio row per plan, its price on the right. */
	import OptionRow from "../controls/OptionRow.svelte";

	interface Props {
		plans: PlanChoice[];
		value: string | null;
		label?: string;
		disabled?: boolean;
		onchange: (id: string) => void;
	}

	let { plans, value, label = "Plan", disabled = false, onchange }: Props = $props();
</script>

<div role="radiogroup" aria-label={label} class="flex flex-col gap-2" data-plan-picker>
	{#each plans as plan (plan.id)}
		<span class="contents" data-plan-choice={plan.id}>
			<OptionRow title={plan.name} description={plan.tooSmall ?? plan.description} selected={value === plan.id} disabled={disabled || !!plan.tooSmall || !!plan.unavailable} onselect={() => onchange(plan.id)}>
				{#snippet trailing()}
					<span class="flex flex-none flex-col items-end gap-0.5 text-right">
						<span class="whitespace-nowrap text-body"><span class="font-semibold">{plan.price}</span>{#if plan.per}<span class="text-small text-fg-muted">{` ${plan.per}`}</span>{/if}</span>
						{#if plan.current}<span class="text-small text-fg-muted">Current plan</span>{:else if plan.unavailable}<span class="text-small text-fg-muted" data-plan-unavailable>{plan.unavailable}</span>{:else if plan.perMonth}<span class="text-small text-fg-muted">{plan.perMonth}</span>{/if}
					</span>
				{/snippet}
			</OptionRow>
		</span>
	{/each}
</div>
