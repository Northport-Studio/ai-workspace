<script lang="ts">
	import { untrack } from "svelte";
	import { inlineEditKey } from "./keys.ts";

	interface Props {
		value: string;
		/** Shown, muted, while the value is empty. */
		placeholder?: string;
		/** A text area: Enter is a new line, Mod+Enter commits. */
		multiline?: boolean;
		/** What is wrong with a draft (`null` when it is fine): the edit stays open with the message under it. */
		validate?: (draft: string) => string | null;
		disabled?: boolean;
		/** Its accessible name, e.g. "Project name". */
		label?: string;
		/** The new value. A promise keeps the field dimmed (`is-saving`) until it settles; a rejection reopens the edit with its message. */
		oncommit: (value: string) => void | Promise<void>;
		oncancel?: () => void;
		/** The design system's state sheets: draw one state without the pointer. */
		show?: "hover" | "focus" | "editing" | "saving" | "error";
		/** Opens the edit each time it goes up, e.g. from the F2 "rename" command. 0 opens nothing. */
		requested?: number;
		class?: string;
	}

	let { value, placeholder = "", multiline = false, validate, disabled = false, label, oncommit, oncancel, show, requested = 0, class: klass = "" }: Props = $props();

	const uid = $props.id();
	// ui-state: whether the text is open as an input.
	let editing = $state(false);
	// ui-state: the text being typed, before it is committed.
	let draft = $state("");
	// ui-state: the message from `validate` or a failed commit, shown under the open edit.
	let error = $state<string | null>(null);
	// ui-state: a commit promise is pending.
	let saving = $state(false);
	// ui-state: the idle text, to give the focus back to after an edit.
	let idle = $state<HTMLElement>();

	const open = $derived(editing || show === "editing" || show === "error");
	const message = $derived(error ?? (show === "error" ? "Something is wrong with this value." : null));

	function start() {
		if (disabled || saving) return;
		draft = value;
		error = null;
		editing = true;
	}

	// ui-state: the last `requested` count acted on, so a re-render does not reopen the edit.
	let served = untrack(() => requested);
	$effect(() => {
		if (requested <= served) return;
		served = requested;
		untrack(start);
	});

	function close() {
		editing = false;
		error = null;
		queueMicrotask(() => idle?.focus());
	}

	function cancel() {
		close();
		oncancel?.();
	}

	async function commit() {
		if (!editing) return;
		const problem = validate?.(draft) ?? null;
		if (problem) {
			error = problem;
			return;
		}
		if (draft === value) return close();
		const next = draft;
		editing = false;
		error = null;
		const done = oncommit(next);
		if (!done) return queueMicrotask(() => idle?.focus());
		saving = true;
		try {
			await done;
			queueMicrotask(() => idle?.focus());
		} catch (failure) {
			draft = next;
			error = failure instanceof Error ? failure.message : String(failure);
			editing = true;
		} finally {
			saving = false;
		}
	}

	function keydown(event: KeyboardEvent) {
		const action = inlineEditKey(event.key, { editing: open, multiline, mod: event.metaKey || event.ctrlKey });
		if (!action) return;
		event.preventDefault();
		event.stopPropagation();
		if (action === "start") start();
		else if (action === "cancel") cancel();
		else void commit();
	}

	/** Focus the input as it opens, with its text selected. */
	function grab(el: HTMLInputElement | HTMLTextAreaElement) {
		if (!editing) return;
		el.focus();
		el.select();
	}
</script>

{#if open}
	<span class={["p-inline-edit", "is-editing", multiline && "multi", message && "is-error", klass]}>
		{#if multiline}
			<textarea use:grab value={draft} aria-label={label} aria-invalid={message ? true : undefined} aria-describedby={message ? `${uid}-error` : undefined} rows={3} oninput={(e) => (draft = e.currentTarget.value)} onkeydown={keydown} onblur={() => void commit()}></textarea>
		{:else}
			<input use:grab value={draft} aria-label={label} aria-invalid={message ? true : undefined} aria-describedby={message ? `${uid}-error` : undefined} oninput={(e) => (draft = e.currentTarget.value)} onkeydown={keydown} onblur={() => void commit()} />
		{/if}
	</span>
	{#if message}<span id="{uid}-error" class="p-field-error" role="alert">{message}</span>{/if}
{:else}
	<span
		bind:this={idle}
		role="button"
		tabindex={disabled ? -1 : 0}
		aria-label={label ? `${label}: ${value || placeholder}` : undefined}
		aria-disabled={disabled || undefined}
		onclick={start}
		onkeydown={keydown}
		class={["p-inline-edit", !value && "is-empty", (saving || show === "saving") && "is-saving", show === "hover" && "is-hover", show === "focus" && "is-focus", disabled && "disabled", klass]}
	>
		{value || placeholder}
	</span>
{/if}

<style>
	.p-inline-edit:focus-visible,
	.p-inline-edit > :focus-visible {
		outline: none;
	}
	.p-inline-edit.multi {
		display: flex;
		align-items: stretch;
		padding: 4px;
	}
	.p-inline-edit > textarea {
		font: inherit;
		color: inherit;
		border: 0;
		outline: none;
		background: transparent;
		padding: 0;
		width: 100%;
		resize: vertical;
	}
	.p-inline-edit.is-editing.is-error {
		box-shadow:
			inset 0 0 0 1px var(--danger),
			0 0 0 3px color-mix(in srgb, var(--danger) 18%, transparent);
	}
	.p-inline-edit.disabled {
		cursor: default;
		color: var(--text-3);
	}
	.p-inline-edit.disabled:hover {
		background: transparent;
	}
	.p-field-error {
		margin-top: 2px;
	}
</style>
