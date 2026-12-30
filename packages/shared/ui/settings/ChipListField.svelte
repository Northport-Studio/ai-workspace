<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import TextField from "../TextField.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** What is in the list, in order. */
		items: string[];
		/** What is typed in the field, not added yet. */
		value: string;
		/** Accessible name of the field ("Allowed email domain"). */
		label: string;
		placeholder?: string;
		/** Mono text before what is typed and before each chip ("@"). */
		prefix?: string;
		/** Under the field: why what was typed was refused. */
		error?: string | null;
		/** Said in place of the chips when the list is empty. */
		empty?: string;
		addLabel?: string;
		/** Read-only: no field, no remove buttons. */
		disabled?: boolean;
		/** A change is being saved. */
		busy?: boolean;
		/** `data-` name for tests and captures. */
		name?: string;
		oninput: (value: string) => void;
		/** Enter or the button: add what is typed. */
		onadd: (value: string) => void;
		onremove: (item: string) => void;
	}

	let { items, value, label, placeholder, prefix, error = null, empty, addLabel = "Add", disabled = false, busy = false, name, oninput, onadd, onremove }: Props = $props();

	function add() {
		const text = value.trim();
		if (text && !busy) onadd(text);
	}
</script>

<!-- A short list of values edited in place: chips with a remove button, and a field to add one more. -->
<div class="flex min-w-0 flex-col gap-2.5" data-chip-list={name}>
	{#if items.length > 0}
		<ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={label}>
			{#each items as item (item)}
				<li class={cx("flex h-8 min-w-0 items-center gap-1 rounded-(--r-2) border border-line-strong bg-(--panel) font-mono text-(length:--text-sm)/(--lh) text-fg", disabled ? "px-2.5" : "pl-2.5 pr-1")} data-chip={item}>
					<span class="min-w-0 truncate">{prefix ?? ""}{item}</span>
					{#if !disabled}
						<button
							type="button"
							class="grid h-6 w-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent p-0 text-(--text-2) hover:bg-(--hover) hover:text-fg disabled:opacity-50"
							aria-label="Remove {prefix ?? ''}{item}"
							title="Remove"
							disabled={busy}
							onclick={() => onremove(item)}
						>
							<Icon name="x" size={14} />
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if empty}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{empty}</p>
	{/if}
	{#if !disabled}
		<div class="flex min-w-0 flex-wrap items-start gap-2">
			<TextField class="min-w-[200px] flex-1" size="sm" mono {prefix} name={name ? `${name}-input` : undefined} autocomplete="off" {placeholder} {error} {value} {oninput} onenter={add} />
			<Button variant="secondary" size="sm" class="flex-none" loading={busy} disabled={!value.trim() || busy} onclick={add}>{addLabel}</Button>
		</div>
	{/if}
</div>
