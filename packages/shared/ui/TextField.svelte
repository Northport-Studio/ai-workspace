<script lang="ts">
	import { cx } from "./cx.ts";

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
		size?: "sm" | "md" | "lg";
		/** Darker inset background used inside cards and dialogs. */
		inset?: boolean;
		autofocus?: boolean;
		class?: string;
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
		class: klass = "",
		oninput,
		onenter,
		onkeydown,
		onblur,
	}: Props = $props();

	const PAD = { sm: "p-[8px] text-[12.5px] rounded-[7px]", md: "p-[11px] text-[14px] rounded-[9px]", lg: "p-[12px] text-[14px] rounded-[10px]" };

	function keydown(event: KeyboardEvent) {
		onkeydown?.(event);
		if (event.key === "Enter" && !event.defaultPrevented) onenter?.();
	}
</script>

<label class={cx("flex flex-col gap-[7px] text-[12.5px] text-fg-3", klass)}>
	{#if label}<span>{label}</span>{/if}
	<span
		class={cx(
			"flex items-center overflow-hidden border transition-colors duration-100 focus-within:border-accent/70",
			error ? "border-red-tint/60" : "border-line-3",
			inset ? "bg-input" : "bg-surface",
			size === "sm" ? "rounded-[7px]" : size === "lg" ? "rounded-[10px]" : "rounded-[9px]",
		)}
	>
		{#if prefix}<span class="pl-[11px] font-mono text-[13px] text-fg-5">{prefix}</span>{/if}
		<!-- svelte-ignore a11y_autofocus -->
		<input
			{type}
			{name}
			{placeholder}
			{disabled}
			{autocomplete}
			{autofocus}
			{value}
			oninput={(e) => oninput?.(e.currentTarget.value)}
			onkeydown={keydown}
			{onblur}
			aria-invalid={error ? true : undefined}
			class={cx(
				"min-w-0 flex-1 border-none bg-transparent text-fg outline-none",
				PAD[size],
				prefix && "pl-[2px]",
				mono && "font-mono !text-[13px]",
				disabled && "opacity-60",
			)}
		/>
	</span>
	{#if error}<span class="text-[11.5px] text-red-text">{error}</span>{:else if hint}<span class="text-[11.5px] text-fg-5">{hint}</span>{/if}
</label>
