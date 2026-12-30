<script lang="ts" module>
	/** Something agents stop and ask about first. `amount`: the monthly spend for `spend`. */
	export interface AskBeforeItem {
		kind: "apps" | "secrets" | "delete-data" | "spend" | "merge" | "custom";
		label: string;
		amount?: number;
	}

	/** The label of the spend limit: "Over €100 a month". */
	export const spendLabel = (amount: number): string => `Over €${amount} a month`;

	/** Offered, not on by default: with it, a finished project waits for the person's Merge, also on autopilot. */
	export const MERGE_ITEM: AskBeforeItem = { kind: "merge", label: "Merging a project into the base branch" };
</script>

<script lang="ts">
	/*
	 * The workspace's "Ask before" (settings → Agents): removable chips, the spend limit's amount editable, "+ Add" for
	 * a custom one. `title` null leaves the heading to the setting's row, `plain` drops the tinted box, and `offer` is
	 * the item offered when it is not on the list.
	 */
	import { tick } from "svelte";
	import Icon from "../../Icon.svelte";
	import type { IconName } from "../../icons.ts";

	interface Props {
		items: AskBeforeItem[];
		onchange: (items: AskBeforeItem[]) => void;
		disabled?: boolean;
		/** The heading, and the group's name; null shows none (the group is named by `label`). */
		title?: string | null;
		label?: string;
		/** No tinted box around the chips. */
		plain?: boolean;
		/** Offered with a dashed chip while the list does not have its kind; null offers nothing. */
		offer?: AskBeforeItem | null;
		/** What the box for a custom one says. */
		placeholder?: string;
	}

	let { items, onchange, disabled = false, title = "Ask before", label, plain = false, offer = MERGE_ITEM, placeholder = "Always ask before…" }: Props = $props();

	const ICON: Record<Exclude<AskBeforeItem["kind"], "spend">, IconName> = { apps: "globe", secrets: "key", "delete-data": "trash", merge: "merge", custom: "help" };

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
	// Plain (a setting's row): the larger chips of a settings field, words only, and Add as a quiet button.
	const chip = $derived(plain ? "inline-flex h-8 max-w-full flex-none items-center gap-1 rounded-(--r-2) border border-line bg-bg-subtle pl-2.5 pr-1 text-(length:--text-md)/(--lh) text-fg" : "inline-flex h-6 max-w-full flex-none items-center gap-1 rounded-(--r-2) border border-line bg-(--panel) pl-2 text-(length:--text-sm)/(--lh) text-(--text-2)");
</script>

<div class={plain ? "flex flex-col gap-1.5" : "flex flex-col gap-1.5 rounded-(--r-2) bg-bg-subtle px-2.5 py-2"} role="group" aria-label={label ?? title ?? "Ask before"} data-ask-before-list>
	{#if title}<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{title}</span>{/if}
	<ul class={plain ? "m-0 flex list-none flex-wrap items-center gap-2 p-0" : "m-0 flex list-none flex-wrap items-center gap-1 p-0"}>
		{#each items as item, index (`${item.kind}:${item.label}`)}
			<li class={chip} data-ask-before={item.kind}>
				{#if item.kind === "spend"}
					<span class="flex-none font-medium" aria-hidden="true">€</span>
					{#if editing === index}
						<label class="inline-flex items-center gap-1">Over €<input
								type="number"
								min="1"
								max="1000000"
								class="h-5 w-16 rounded-(--r-2) border border-line-strong bg-bg px-1 text-(length:--text-sm)/(--lh) text-fg outline-none focus:border-accent"
								aria-label="Monthly amount in euros"
								bind:value={amount}
								onblur={commitAmount}
								onkeydown={(event) => {
									if (event.key === "Enter") (event.preventDefault(), commitAmount());
									if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), (editing = null));
								}}
								data-ask-before-amount
							/>a month</label>
					{:else}
						<button type="button" {disabled} class="min-w-0 truncate rounded-(--r-2) border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg hover:underline" title="Change the amount" onclick={() => startAmount(index)} data-ask-before-edit>{item.label}</button>
					{/if}
				{:else}
					{#if !plain}<Icon name={ICON[item.kind]} size={12} class="flex-none" />{/if}<span class="min-w-0 truncate">{item.label}</span>
				{/if}
				<button type="button" {disabled} aria-label={plain ? `Remove ${item.label}` : `Stop asking before ${item.label}`} class="grid {plain ? 'size-6' : 'size-5'} flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-current opacity-70 hover:bg-(--hover) hover:opacity-100" onclick={() => remove(index)} data-ask-before-remove><Icon name="x" size={12} /></button>
			</li>
		{/each}
		<li class="flex-none">
			{#if adding}
				<input
					bind:this={addField}
					bind:value={draft}
					maxlength="80"
					{placeholder}
					aria-label="Something to always ask about"
					class="{plain ? 'h-8 text-(length:--text-md)/(--lh)' : 'h-6 text-(length:--text-sm)/(--lh)'} w-52 max-w-full rounded-(--r-2) border border-line-strong bg-bg px-2 text-fg outline-none placeholder:text-(--text-2) focus:border-accent"
					onblur={commitAdd}
					onkeydown={(event) => {
						if (event.key === "Enter") (event.preventDefault(), commitAdd());
						if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), (adding = false), (draft = ""));
					}}
					data-ask-before-input
				/>
			{:else}
				<button type="button" {disabled} class={plain ? "inline-flex h-8 items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-md)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" : "inline-flex h-6 items-center gap-1 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg"} onclick={() => void startAdd()} data-ask-before-add><Icon name="plus" size={plain ? 14 : 12} />Add</button>
			{/if}
		</li>
		{#if offer && !adding && !items.some((item) => item.kind === offer.kind)}
			<li class="flex-none">
				<button type="button" {disabled} class="inline-flex h-6 items-center gap-1 rounded-(--r-2) border border-dashed border-line bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" title={offer.kind === "merge" ? "Without it, a finished project can be merged without a person's Merge" : undefined} onclick={() => onchange([...items, offer])} data-ask-before-offer={offer.kind}><Icon name={offer.kind === "spend" ? "help" : ICON[offer.kind]} size={12} />{offer.label}</button>
			</li>
		{/if}
	</ul>
</div>
