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

	/** `sm` 32px for toolbars, `md` 40px, `lg` 44px for sign-in forms. A prefix uses the same text size as the value. */
	const HEIGHT = { sm: "h-8", md: "h-10", lg: "h-11" };
	const TEXT = { sm: "text-small", md: "text-body", lg: "text-body" };
	const PX = { sm: "px-2.5", md: "px-3", lg: "px-3" };
	const PREFIX_PL = { sm: "pl-2.5", md: "pl-3", lg: "pl-3" };
	const PREFIX_PR = { sm: "pr-2.5", md: "pr-3", lg: "pr-3" };

	function keydown(event: KeyboardEvent) {
		onkeydown?.(event);
		if (event.key === "Enter" && !event.defaultPrevented) onenter?.();
	}
</script>

<label class={cx("flex flex-col gap-1.5 text-small text-fg", klass)}>
	{#if label}<span class="font-medium">{label}</span>{/if}
	<span
		data-field="box"
		class={cx(
			"flex items-center rounded-control border transition-colors duration-150",
			error ? "border-danger" : "border-gray-9",
			inset ? "bg-surface" : "bg-surface",
		)}
	>
		{#if prefix}<span class={cx("flex-none select-none whitespace-nowrap text-fg-muted", PREFIX_PL[size], TEXT[size], mono && "font-mono", disabled && "opacity-60")}>{prefix}</span>{/if}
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
				"min-w-0 flex-1 rounded-control border-none bg-transparent text-fg placeholder:text-fg-muted",
				HEIGHT[size],
				TEXT[size],
				prefix ? `pl-0 ${PREFIX_PR[size]}` : PX[size],
				mono && "font-mono",
				disabled && "opacity-60",
			)}
		/>
	</span>
	{#if error}
		<span class="flex items-start gap-1.5 text-small text-danger-text" role="alert"><Icon name="alert" size={16} class="mt-0.5" />{error}</span>
	{:else if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
</label>
