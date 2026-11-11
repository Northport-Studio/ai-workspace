<script lang="ts">
	/*
	 * A goal's budget, in the Budget popover of its header: what it spent, the amount in dollars, Save, and No limit when it
	 * has one. Stateless: the typed amount comes in as `value`, and its error (an amount at or under the spend) too.
	 */
	import Button from "../Button.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		/** The amount as typed, in dollars. */
		value: string;
		/** What it spent, as the header says it ("$18"). */
		spent: string;
		/** Its budget now ("$50"); null: no limit. */
		current: string | null;
		error?: string | null;
		busy?: "save" | "clear" | null;
		disabled?: boolean;
		onchange: (value: string) => void;
		onsave: () => void;
		/** No limit: the budget is cleared. */
		onclear: () => void;
	}

	let { value, spent, current, error = null, busy = null, disabled = false, onchange, onsave, onclear }: Props = $props();
</script>

<form
	class="flex flex-col gap-3 text-small text-fg"
	data-goal-budget-form
	onsubmit={(event) => {
		event.preventDefault();
		if (!disabled) onsave();
	}}
>
	<div class="flex flex-col gap-1">
		<span class="font-bold">Budget</span>
		<span class="text-fg-muted" data-goal-budget-spent>Spent <b class="text-fg">{spent}</b>{current ? ` of ${current}` : ", no limit set"}. At the budget the goal pauses and asks to raise it or stop.</span>
	</div>
	<TextField {value} prefix="$" ariaLabel="Budget in dollars" placeholder="50" inset autofocus {error} {disabled} data={{ "data-goal-budget-input": "" }} oninput={onchange} />
	<div class="flex flex-wrap items-center gap-2">
		<Button type="submit" variant="primary" size="sm" loading={busy === "save"} disabled={disabled || !!error || !value.trim()}>{current ? "Save budget" : "Set budget"}</Button>
		{#if current}<Button variant="ghost" size="sm" loading={busy === "clear"} {disabled} onclick={onclear}>No limit</Button>{/if}
	</div>
</form>
