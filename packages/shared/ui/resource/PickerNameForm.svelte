<script lang="ts">
	/* Naming something new from inside a `Picker`'s list: the field, its button, and a way out. */
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";

	interface Props {
		/** The field's name. */
		label: string;
		value: string;
		placeholder?: string;
		/** What the button says. */
		submit: string;
		busy?: boolean;
		/** A line under the field. */
		hint?: string;
		mono?: boolean;
		oninput: (value: string) => void;
		onsubmit: () => void;
		/** A Cancel button, and Escape in the field. */
		oncancel?: () => void;
		/** The button sits next to Cancel with its own busy word. */
		cancelButton?: boolean;
	}

	let { label, value, placeholder, submit, busy = false, hint, mono = false, oninput, onsubmit, oncancel, cancelButton = false }: Props = $props();

	function focusOnMount(node: HTMLInputElement) {
		node.focus();
		node.select();
	}
</script>

<form class="flex flex-col gap-1.5 border-t border-line p-2" data-picker-name-form onsubmit={(event) => { event.preventDefault(); if (!busy && value.trim()) onsubmit(); }}>
	<div class="flex items-center gap-1.5">
		<input
			use:focusOnMount
			type="text"
			aria-label={label}
			autocomplete="off"
			spellcheck="false"
			{value}
			{placeholder}
			disabled={busy}
			class={cx("h-9 min-w-0 flex-1 rounded-(--r-2) border border-line-strong bg-bg px-2.5 text-fg placeholder:text-(--text-2)", mono ? "font-mono text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh)")}
			oninput={(event) => oninput(event.currentTarget.value)}
			onkeydown={(event) => {
				if (event.key !== "Escape" || !oncancel) return;
				event.stopPropagation();
				oncancel();
			}}
		/>
		<Button type="submit" size="sm" loading={busy} disabled={busy || !value.trim()}>{submit}</Button>
		{#if oncancel && cancelButton}<Button variant="secondary" size="sm" disabled={busy} onclick={() => oncancel()}>Cancel</Button>{/if}
	</div>
	{#if hint}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>{/if}
</form>
