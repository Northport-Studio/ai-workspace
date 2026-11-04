<script lang="ts" module>
	/** Something a goal's agent always asks about, also on autopilot. `amount`: the monthly spend for `spend`. */
	export interface GoalAlwaysAskItem {
		kind: "apps" | "secrets" | "delete-data" | "spend" | "merge" | "custom";
		label: string;
		amount?: number;
	}

	/** The label of the spend limit: "Over €100 a month". */
	export const spendLabel = (amount: number): string => `Over €${amount} a month`;

	/** Offered, not on by default: with it, a finished project waits for the person's Merge, also on autopilot. */
	export const MERGE_ITEM: GoalAlwaysAskItem = { kind: "merge", label: "Merging a project into the base branch" };
</script>

<script lang="ts">
	/* Goal mode's "Always asks, also on autopilot": removable chips, the spend limit's amount editable, "+ Add" for a custom one. */
	import { tick } from "svelte";
	import Icon from "../../Icon.svelte";
	import type { IconName } from "../../icons.ts";

	interface Props {
		items: GoalAlwaysAskItem[];
		onchange: (items: GoalAlwaysAskItem[]) => void;
		disabled?: boolean;
	}

	let { items, onchange, disabled = false }: Props = $props();

	const ICON: Record<Exclude<GoalAlwaysAskItem["kind"], "spend">, IconName> = { apps: "globe", secrets: "key", "delete-data": "trash", merge: "merge", custom: "help" };

	/** "+ Add" is typing a custom one. */
	let adding = $state(false);
	let draft = $state("");
	let addField = $state<HTMLInputElement>();
	/** The spend chip whose amount is being edited (its index). */
	let editing = $state<number | null>(null);
	let amount = $state("");

	async function startAdd() {
		adding = true;
		draft = "";
		await tick();
		addField?.focus();
	}

	function commitAdd() {
		const label = draft.trim().slice(0, 80);
		adding = false;
		draft = "";
		if (label && !items.some((item) => item.label.toLowerCase() === label.toLowerCase())) onchange([...items, { kind: "custom", label }]);
	}

	function startAmount(index: number) {
		editing = index;
		amount = String(items[index]?.amount ?? 100);
	}

	function commitAmount() {
		const index = editing;
		editing = null;
		if (index === null) return;
		const value = Math.round(Number(amount));
		if (!Number.isFinite(value) || value < 1 || value > 1_000_000) return;
		onchange(items.map((item, i) => (i === index ? { ...item, amount: value, label: spendLabel(value) } : item)));
	}

	const remove = (index: number) => onchange(items.filter((_, i) => i !== index));
	const chip = "inline-flex h-6 max-w-full flex-none items-center gap-1 rounded-control border border-line bg-surface pl-2 text-small text-fg-muted";
</script>

<div class="flex flex-col gap-1.5 rounded-control bg-bg-subtle px-2.5 py-2" role="group" aria-label="Always asks, also on autopilot" data-goal-always-ask>
	<span class="text-small font-semibold text-fg">Always asks, also on autopilot</span>
	<ul class="m-0 flex list-none flex-wrap items-center gap-1 p-0">
		{#each items as item, index (`${item.kind}:${item.label}`)}
			<li class={chip} data-goal-ask={item.kind}>
				{#if item.kind === "spend"}
					<span class="flex-none font-medium" aria-hidden="true">€</span>
					{#if editing === index}
						<label class="inline-flex items-center gap-1">Over €<input
								type="number"
								min="1"
								max="1000000"
								class="h-5 w-16 rounded-control border border-line-strong bg-bg px-1 text-small text-fg outline-none focus:border-focus"
								aria-label="Monthly amount in euros"
								bind:value={amount}
								onblur={commitAmount}
								onkeydown={(event) => {
									if (event.key === "Enter") (event.preventDefault(), commitAmount());
									if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), (editing = null));
								}}
								data-goal-ask-amount
							/>a month</label>
					{:else}
						<button type="button" {disabled} class="min-w-0 truncate rounded-control border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg hover:underline" title="Change the amount" onclick={() => startAmount(index)} data-goal-ask-edit>{item.label}</button>
					{/if}
				{:else}
					<Icon name={ICON[item.kind]} size={12} class="flex-none" /><span class="min-w-0 truncate">{item.label}</span>
				{/if}
				<button type="button" {disabled} aria-label="Stop always asking about {item.label}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-current opacity-70 hover:bg-surface-hover hover:opacity-100" onclick={() => remove(index)} data-goal-ask-remove><Icon name="close" size={12} /></button>
			</li>
		{/each}
		<li class="flex-none">
			{#if adding}
				<input
					bind:this={addField}
					bind:value={draft}
					maxlength="80"
					placeholder="Always ask before…"
					aria-label="Something to always ask about"
					class="h-6 w-52 rounded-control border border-line-strong bg-bg px-2 text-small text-fg outline-none placeholder:text-fg-muted focus:border-focus"
					onblur={commitAdd}
					onkeydown={(event) => {
						if (event.key === "Enter") (event.preventDefault(), commitAdd());
						if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), (adding = false), (draft = ""));
					}}
					data-goal-ask-input
				/>
			{:else}
				<button type="button" {disabled} class="inline-flex h-6 items-center gap-1 rounded-control border border-line bg-surface px-2 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => void startAdd()} data-goal-ask-add><Icon name="plus" size={12} />Add</button>
			{/if}
		</li>
		{#if !adding && !items.some((item) => item.kind === "merge")}
			<li class="flex-none">
				<button type="button" {disabled} class="inline-flex h-6 items-center gap-1 rounded-control border border-dashed border-line bg-transparent px-2 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" title="Without it, Autopilot merges a finished stage through the merge queue and goes on" onclick={() => onchange([...items, MERGE_ITEM])} data-goal-ask-offer="merge"><Icon name="merge" size={12} />{MERGE_ITEM.label}</button>
			</li>
		{/if}
	</ul>
</div>
