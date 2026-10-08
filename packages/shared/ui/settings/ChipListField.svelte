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
<div class="flex min-w-0 flex-col gap-[10px]" data-chip-list={name}>
	{#if items.length > 0}
		<ul class="m-0 flex list-none flex-wrap gap-[6px] p-0" aria-label={label}>
			{#each items as item (item)}
				<li class={cx("flex min-w-0 items-center gap-[4px] rounded-control border border-line-strong bg-bg py-[3px] font-mono text-small text-fg", disabled ? "px-[9px]" : "pl-[9px] pr-[3px]")} data-chip={item}>
					<span class="min-w-0 truncate">{prefix ?? ""}{item}</span>
					{#if !disabled}
						<button
							type="button"
							class="grid h-[20px] w-[20px] flex-none place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-50"
							aria-label="Remove {prefix ?? ''}{item}"
							title="Remove"
							disabled={busy}
							onclick={() => onremove(item)}
						>
							<Icon name="close" size={11} />
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if empty}
		<p class="m-0 text-small text-fg-muted">{empty}</p>
	{/if}
	{#if !disabled}
		<div class="flex min-w-0 flex-wrap items-start gap-[8px]">
			<TextField class="min-w-[200px] flex-1" size="sm" mono {prefix} name={name ? `${name}-input` : undefined} autocomplete="off" {placeholder} {error} {value} {oninput} onenter={add} />
			<Button variant="secondary" size="sm" class="h-[38px] flex-none" loading={busy} disabled={!value.trim() || busy} onclick={add}>{addLabel}</Button>
		</div>
	{/if}
</div>
