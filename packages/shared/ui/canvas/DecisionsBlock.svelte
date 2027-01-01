<script lang="ts">
	/*
	 * A table of decisions in a doc: key, value, who settled it (the state) and why, one row each. Open rows are tinted:
	 * they still need an answer. Cells are edited in place; a cell's change is sent when it is left (or on Enter), so
	 * one edit is one change. Mounted by the doc's editor.
	 */
	import { DECISION_STATE_LABEL, DECISION_STATES, type DecisionRow, type DecisionState } from "../../src/doc/decisions.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		rows: DecisionRow[];
		/** Off: the table is read, not edited. */
		editable?: boolean;
		/** The rows after an edit: a cell, a state, a row added or removed. */
		onchange?: (rows: DecisionRow[]) => void;
	}

	let { rows, editable = false, onchange }: Props = $props();

	/** The row whose state menu is open, and the tag it hangs off. */
	let menu = $state<{ index: number; anchor: HTMLElement } | null>(null);

	const STATE_CLASS: Record<DecisionState, string> = {
		you: "border-line bg-(--panel) text-fg",
		recommended: "border-ok-text bg-transparent text-ok-text",
		assumed: "border-transparent bg-info-bg text-info-text",
		open: "border-warn bg-warn-bg font-semibold text-warn-text",
		limit: "border-line bg-(--press) font-semibold text-fg",
	};

	const COLUMNS = "grid grid-cols-[minmax(96px,140px)_minmax(0,1fr)_108px_minmax(96px,170px)] items-center gap-2.5 px-3";

	function edit(index: number, patch: Partial<DecisionRow>) {
		const row = rows[index];
		if (!row) return;
		const next = { ...row, ...patch };
		if (next.key === row.key && next.value === row.value && next.state === row.state && next.why === row.why) return;
		onchange?.(rows.map((r, i) => (i === index ? next : r)));
	}

	const add = () => onchange?.([...rows, { key: "", value: "", state: "open", why: "" }]);
	const remove = (index: number) => onchange?.(rows.filter((_, i) => i !== index));

	/** Enter keeps what is written, Escape puts back what was there; both leave the cell. A cell is one line. */
	function keydown(event: KeyboardEvent, was: string) {
		if (event.key !== "Enter" && event.key !== "Escape") return;
		const cell = event.currentTarget as HTMLTextAreaElement;
		if (event.key === "Escape") cell.value = was;
		event.preventDefault();
		cell.blur();
	}
</script>

{#snippet cell(index: number, field: "key" | "value" | "why", value: string, label: string, klass: string)}
	{#if editable}
		<textarea
			rows="1"
			class={cx("min-w-0 resize-none overflow-hidden rounded-(--r-2) border-none bg-transparent px-1 py-0.5 -mx-1 text-(length:--text-sm)/(--lh) outline-none [field-sizing:content] placeholder:text-(--text-2)/60 hover:bg-(--hover) focus:bg-(--panel) focus:ring-1 focus:ring-accent", klass)}
			aria-label={label}
			placeholder={field === "why" ? "" : label}
			{value}
			data-decision-cell={field}
			onchange={(event) => edit(index, { [field]: event.currentTarget.value.replace(/\s+/g, " ").trim() } as Partial<DecisionRow>)}
			onkeydown={(event) => keydown(event, value)}
		></textarea>
	{:else}
		<span class={cx("min-w-0 text-(length:--text-sm)/(--lh) [overflow-wrap:anywhere]", klass)}>{value}</span>
	{/if}
{/snippet}

<section role="group" aria-label="Decisions" class="flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg" data-decisions-block>
	<div class="flex min-w-0 items-center gap-2 border-b border-line bg-(--panel) px-3 py-1.5">
		<span class="inline-flex items-center gap-1.5 text-(length:--text-sm)/(--lh) font-bold"><Icon name="table" size={14} class="text-(--text-2)" />Decisions</span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{rows.length} {rows.length === 1 ? "row" : "rows"}</span>
		<span class="flex-1"></span>
		<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden">Key · Value · State · Why</span>
	</div>
	<div class="min-w-0 overflow-x-auto">
		<div class="flex min-w-[600px] flex-col" role="table" aria-label="Decisions">
			<div class={cx(COLUMNS, "py-1 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)")} role="row">
				<span role="columnheader">Key</span><span role="columnheader">Value</span><span role="columnheader">State</span><span role="columnheader">Why</span>
			</div>
			{#each rows as row, i (i)}
				<div class={cx(COLUMNS, "group relative min-h-10 border-t border-line py-1.5", row.state === "open" && "bg-warn-bg")} role="row" data-decision-row={row.state}>
					<span role="cell" class="flex min-w-0">{@render cell(i, "key", row.key, "Key", "flex-1 text-(--text-2)")}</span>
					<span role="cell" class="flex min-w-0">{@render cell(i, "value", row.value, "Value", "flex-1 text-fg")}</span>
					<span role="cell" class="flex min-w-0">
						{#if editable}
							<button
								type="button"
								class={cx("inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh) hover:opacity-80", STATE_CLASS[row.state])}
								aria-haspopup="menu"
								aria-expanded={menu?.index === i}
								aria-label="State: {DECISION_STATE_LABEL[row.state]}"
								data-decision-state={row.state}
								onclick={(event) => (menu = menu?.index === i ? null : { index: i, anchor: event.currentTarget })}>{DECISION_STATE_LABEL[row.state]}</button
							>
						{:else}
							<span class={cx("inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh)", STATE_CLASS[row.state])} data-decision-state={row.state}>{DECISION_STATE_LABEL[row.state]}</span>
						{/if}
					</span>
					<span role="cell" class="flex min-w-0 items-center">
						{@render cell(i, "why", row.why, "Why", "flex-1 text-(--text-2)")}
						{#if editable}
							<IconButton label="Remove row" size={24} class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onclick={() => remove(i)}><Icon name="x" size={14} /></IconButton>
						{/if}
					</span>
				</div>
			{/each}
		</div>
	</div>
	{#if editable}
		<button type="button" class="flex items-center gap-1.5 border-t border-line bg-transparent px-3 py-1.5 text-left text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" data-decision-add onclick={add}>
			<Icon name="plus" size={14} />Add a row
		</button>
	{/if}
</section>

{#if menu && rows[menu.index]}
	<!-- Read with `?.`: choosing closes the menu before the menu is gone. -->
	{@const index = menu?.index ?? -1}
	<Menu anchor={menu?.anchor ?? null} placement="bottom-start" width={180} label="State" onclose={() => (menu = null)}>
		{#each DECISION_STATES as state (state)}
			<MenuItem checked={rows[index]?.state === state} onselect={() => edit(index, { state })}>
				<span class={cx("inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh)", STATE_CLASS[state])}>{DECISION_STATE_LABEL[state]}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}
