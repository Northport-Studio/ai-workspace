<script lang="ts">
	/*
	 * How much of the model's context a message's chips take: a slim bar and "12k / 200k tokens". The warning tone
	 * from 80% of the budget, the danger tone past it. Stateless: the numbers come from the caller
	 * (`POST /v1/workspaces/{ws}/context/preview`).
	 */
	import { budgetLevel, formatTokens } from "../../../src/entity/budget.ts";

	interface Props {
		/** Estimated tokens the context takes. */
		used: number;
		/** The model's context window, in tokens. */
		budget: number;
		/** Some of it could not be sized (the computer is offline): the estimate is at least this. */
		partial?: boolean;
		class?: string;
	}

	let { used, budget, partial = false, class: klass = "" }: Props = $props();

	const level = $derived(budgetLevel(used, budget));
	const share = $derived(budget > 0 ? Math.min(1, used / budget) : 0);
	const words = $derived(`${partial ? "at least " : ""}${formatTokens(used)} / ${formatTokens(budget)} tokens`);
</script>

<div class={["flex min-w-0 items-center gap-2", klass]} data-context-budget={level} title="Context the agent reads with this message, estimated: {words}">
	<div class="h-1 min-w-0 flex-1 overflow-hidden rounded-control bg-surface-active" role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(used, budget)} aria-valuetext={words}>
		<div class={["h-full rounded-control", level === "over" ? "bg-danger" : level === "near" ? "bg-warn" : "bg-fg-muted"]} style:width="{Math.max(share * 100, used > 0 ? 2 : 0)}%"></div>
	</div>
	<span class={["flex-none font-mono text-small tabular-nums", level === "over" ? "text-danger-text" : level === "near" ? "text-warn-text" : "text-fg-muted"]}>{words}</span>
</div>
