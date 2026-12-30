<script lang="ts">
	import Icon from "./Icon.svelte";
	import type { IconName } from "./icons.ts";

	interface Props {
		value: string;
		label?: string;
		placeholder?: string;
		type?: "text" | "email" | "password" | "url" | "search";
		/** Monospace value (paths, slugs, buckets). */
		mono?: boolean;
		/** Fixed text rendered inside the field before the value, e.g. `useyard.app/`. */
		prefix?: string;
		hint?: string;
		error?: string | null;
		disabled?: boolean;
		autocomplete?: HTMLInputElement["autocomplete"];
		name?: string;
		/** Pane's `.p-input` heights: `sm` the small row (toolbars), `md` the row, `lg` the large row (sign-in forms). */
		size?: "sm" | "md" | "lg";
		/** Sunken background used inside cards and dialogs (Pane's `.p-input.sunken`); off draws the raised box. */
		inset?: boolean;
		autofocus?: boolean;
		/** A leading icon (a Lucide id); `type="search"` shows the magnifier on its own. */
		icon?: IconName;
		readonly?: boolean;
		/** The design system's state sheets: draw hover or focus without the pointer. */
		show?: "hover" | "pressed" | "focus";
		class?: string;
		/** Its accessible name without a visible `label`. */
		ariaLabel?: string;
		/** Set on the input, for tests and callers that look it up. */
		data?: Record<string, string>;
		oninput?: (value: string) => void;
		onenter?: () => void;
		onkeydown?: (event: KeyboardEvent) => void;
		onblur?: () => void;
	}

	let {
		value,
		label,
		placeholder,
		type = "text",
		mono = false,
		prefix,
		hint,
		error = null,
		disabled = false,
		autocomplete,
		name,
		size = "md",
		inset = true,
		autofocus = false,
		icon,
		readonly = false,
		show,
		class: klass = "",
		ariaLabel,
		data = {},
		oninput,
		onenter,
		onkeydown,
		onblur,
	}: Props = $props();

	const lead = $derived<IconName | undefined>(icon ?? (type === "search" ? "search" : undefined));

	function keydown(event: KeyboardEvent) {
		onkeydown?.(event);
		// Taken here: the rest of the key must not reach what has the focus once `onenter` closed the dialog this field is in.
		if (event.key === "Enter" && !event.defaultPrevented && onenter) {
			event.preventDefault();
			onenter();
		}
	}
</script>

<label class={["p-field", klass]}>
	{#if label}<span class="p-field-label">{label}</span>{/if}
	<span
		data-field="box"
		class={["p-input", size !== "md" && size, inset && "sunken", error && "is-error", disabled && "is-disabled", readonly && "is-readonly", show === "hover" && "is-hover", show === "focus" && "is-focus"]}
	>
		{#if lead}<Icon name={lead} size={size === "sm" ? "sm" : "md"} class={size === "sm" ? "p-i sm" : "p-i"} />{/if}
		{#if prefix}<span class={["p-affix", mono && "font-mono"]}>{prefix}</span>{/if}
		<!-- svelte-ignore a11y_autofocus -->
		<input
			{type}
			{name}
			{placeholder}
			{disabled}
			{readonly}
			{autocomplete}
			{autofocus}
			{value}
			oninput={(e) => oninput?.(e.currentTarget.value)}
			onkeydown={keydown}
			{onblur}
			aria-invalid={error ? true : undefined}
			aria-label={label ? undefined : ariaLabel}
			{...data}
			class={[mono && "font-mono"]}
		/>
	</span>
	{#if error}
		<span class="p-field-error" role="alert"><Icon name="circle-alert" size="sm" class="p-i" />{error}</span>
	{:else if hint}<span class="p-field-hint">{hint}</span>{/if}
</label>

<style>
	/* Pane's `.p-input` draws the focus ring as an inset shadow; the box-level outline of `[data-field]` would double it. */
	.p-input:focus-within {
		outline: none;
	}
</style>
