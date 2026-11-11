<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface SegmentedItem {
		value: string;
		label: string;
		/** Trailing key hint, e.g. `V` / `H` on the canvas mode switch. */
		hint?: string;
		/** Drawn before the label; `compact` shows it alone. */
		icon?: IconName;
		/** The tooltip. */
		title?: string;
		/** On its button. */
		data?: Record<string, string | undefined>;
		/** This one choice is off (the reason sits beside the control). */
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { focusTab, rovingIndex } from "./roving.ts";

	interface Props {
		items: SegmentedItem[];
		value: string;
		onchange: (value: string) => void;
		/** `inset` sits in a toolbar (container tabs); `raised` floats on the canvas (Select / Hand). */
		variant?: "inset" | "raised";
		/** `sm` shares a row with a file's path, `lg` is the composer's. */
		size?: "sm" | "md" | "lg";
		/** `tabs` switches what is shown below it, `radio` is a setting of what is there. */
		role?: "tabs" | "radio";
		/** Icons only (a narrow bar; 44px on a phone): the names are the buttons' labels. */
		compact?: boolean;
		disabled?: boolean;
		label?: string;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { items, value, onchange, variant = "inset", size = "md", role = "tabs", compact = false, disabled = false, label, class: klass = "", ...rest }: Props = $props();

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next < 0) return;
		event.preventDefault();
		event.stopPropagation();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}

	const HEIGHT = { sm: "min-h-6 px-2", md: "h-8 px-3", lg: "h-8 px-2.5 max-sm:h-10" };
</script>

<div
	{...rest}
	role={role === "radio" ? "radiogroup" : "tablist"}
	aria-label={label}
	class={cx("inline-flex max-w-full flex-none gap-0.5 rounded-panel p-0.5", size === "lg" && "overflow-x-auto", variant === "inset" ? "bg-bg-subtle" : "border border-line bg-surface", klass)}
>
	{#each items as item, i (item.value)}
		{@const active = item.value === value}
		<button
			{...item.data}
			type="button"
			role={role === "radio" ? "radio" : "tab"}
			aria-selected={role === "radio" ? undefined : active}
			aria-checked={role === "radio" ? active : undefined}
			aria-label={compact ? item.label : undefined}
			title={item.title ?? (compact ? item.label : undefined)}
			tabindex={active ? 0 : -1}
			disabled={disabled || item.disabled}
			onclick={() => !active && onchange(item.value)}
			onkeydown={(e) => keydown(e, i)}
			class={cx(
				"flex flex-none items-center gap-2 whitespace-nowrap rounded-control text-small transition-colors",
				compact ? "size-8 justify-center max-sm:size-11" : HEIGHT[size],
				active ? "bg-surface-active font-medium text-fg" : "text-fg-muted hovered:bg-surface-hover hovered:text-fg pressed:bg-surface-active pressed:text-fg",
				(disabled || item.disabled) && "cursor-not-allowed opacity-50",
			)}
		>
			{#if item.icon}<Icon name={item.icon} size={compact ? 20 : 16} class="flex-none max-sm:size-5 sm:size-4" />{/if}
			{#if !compact}
				{item.label}
				{#if item.hint}<span class="font-mono text-small text-fg-muted">{item.hint}</span>{/if}
			{/if}
		</button>
	{/each}
</div>
