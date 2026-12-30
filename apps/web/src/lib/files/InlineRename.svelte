<script lang="ts">
	import { onMount } from "svelte";
	import { nameParts } from "./rename.ts";

	/**
	 * A Files row's name, renaming in place (A8): Pane's `.p-inline.is-editing` input with the stem selected. A
	 * bundle's ending (`.ydoc`) is shown after the input and can not be typed away; a file's extension is in the input
	 * but left out of the selection, as in the Finder. Enter sends, Escape or leaving with nothing changed cancels.
	 * A local input until the shared InlineRename lands; the same props.
	 */
	let {
		name,
		dir,
		error = null,
		busy = false,
		onsubmit,
		oncancel,
	}: {
		name: string;
		dir: boolean;
		/** Why the typed name can not be used: shown under it, the input stays. */
		error?: string | null;
		busy?: boolean;
		onsubmit: (typed: string) => void;
		oncancel: () => void;
	} = $props();

	const parts = $derived(nameParts(name, dir));
	// ui-state: what is typed, until Enter; and the input, to select the stem on opening.
	let typed = $state("");
	let input = $state<HTMLInputElement>(); // ui-state: the input, to select the stem

	onMount(() => {
		typed = parts.locked ? parts.stem : name;
		queueMicrotask(() => {
			input?.focus();
			input?.setSelectionRange(0, parts.stem.length);
		});
	});

	function keydown(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			if (!busy) onsubmit(typed);
		} else if (event.key === "Escape") {
			event.preventDefault();
			oncancel();
		}
	}

	function blur() {
		if (busy) return;
		const same = parts.locked ? typed === parts.stem : typed === name;
		if (same) oncancel();
		else onsubmit(typed);
	}
</script>

<span class="rename" data-files-rename>
	<span class="line">
		<input
			bind:this={input}
			bind:value={typed}
			class="p-inline is-editing field"
			class:bad={!!error}
			aria-label="New name"
			aria-invalid={!!error}
			aria-describedby={error ? "files-rename-error" : undefined}
			spellcheck="false"
			autocomplete="off"
			disabled={busy}
			onkeydown={keydown}
			onblur={blur}
			onclick={(e) => e.stopPropagation()}
		/>
		{#if parts.locked}<span class="p-ext">{parts.suffix}</span>{/if}
	</span>
	{#if error}<span class="p-inline-hint err" id="files-rename-error" role="alert">{error}</span>{:else}<span class="p-inline-hint">Enter to rename · Esc to cancel</span>{/if}
</span>

<style>
	.rename {
		display: inline-flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		max-width: 100%;
	}
	.line {
		display: inline-flex;
		align-items: baseline;
		min-width: 0;
	}
	.field {
		font: inherit;
		border: 0;
		min-width: 8ch;
		width: 100%;
		padding: 1px 4px;
		margin: 0;
	}
	.field.bad {
		box-shadow: inset 0 0 0 1px var(--danger);
	}
	.err {
		color: var(--danger);
		white-space: normal;
		font-family: var(--font-ui);
		line-height: 1.3;
	}
</style>
