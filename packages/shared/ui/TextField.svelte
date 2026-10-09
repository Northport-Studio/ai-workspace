<script lang="ts">
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";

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

	/** `sm` 32px for toolbars, `md` 40px, `lg` 44px for sign-in forms. */
	const PAD = { sm: "h-8 px-2.5 text-small", md: "h-10 px-3 text-body", lg: "h-11 px-3 text-body" };

	function keydown(event: KeyboardEvent) {
		onkeydown?.(event);
		if (event.key === "Enter" && !event.defaultPrevented) onenter?.();
	}
</script>

<label class={cx("flex flex-col gap-1.5 text-small text-fg", klass)}>
	{#if label}<span class="font-medium">{label}</span>{/if}
	<span
		class={cx(
			"flex items-center overflow-hidden rounded-control border transition-colors duration-150 focus-within:border-focus has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-focus",
			error ? "border-danger" : "border-gray-9",
			inset ? "bg-surface" : "bg-surface",
		)}
	>
		{#if prefix}<span class="pl-3 font-mono text-small text-fg-muted">{prefix}</span>{/if}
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
				"min-w-0 flex-1 border-none bg-transparent text-fg outline-none! placeholder:text-fg-muted",
				PAD[size],
				prefix && "pl-[2px]",
				mono && "font-mono",
				disabled && "opacity-60",
			)}
		/>
	</span>
	{#if error}
		<span class="flex items-start gap-1.5 text-small text-danger-text" role="alert"><Icon name="alert" size={16} class="mt-0.5" />{error}</span>
	{:else if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
</label>
