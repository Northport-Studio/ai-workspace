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
	import Icon from "../Icon.svelte";
	import { rovingNext } from "../inputs/keys.ts";
	import { focusTab } from "./roving.ts";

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

	// Arrows wrap and step over disabled choices; the one moved to is chosen at once (a segmented control has no "focused but not picked").
	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingNext(
			event.key,
			index,
			items.length,
			items.map((item) => disabled || !!item.disabled),
		);
		if (next < 0) return;
		event.preventDefault();
		event.stopPropagation();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}
</script>

<div
	{...rest}
	role={role === "radio" ? "radiogroup" : "tablist"}
	aria-label={label}
	class={["p-seg", size === "sm" && "sm", size === "lg" && "lg", compact && "icons", variant === "raised" && "raised", klass]}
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
			class={[active && "on"]}
		>
			{#if item.icon}<Icon name={item.icon} size={size === "sm" ? "sm" : "md"} class={size === "sm" ? "p-i sm" : "p-i"} />{/if}
			{#if !compact}
				{item.label}
				{#if item.hint}<span class="hint">{item.hint}</span>{/if}
			{/if}
		</button>
	{/each}
</div>

<style>
	.p-seg {
		max-width: 100%;
	}
	.p-seg > button:focus-visible {
		outline: none;
	}
	/* Floats on the canvas: the raised surface with a line, not the sunken toolbar well. */
	.p-seg.raised {
		background: var(--raised);
		box-shadow:
			inset 0 0 0 1px var(--line),
			var(--shadow-1);
	}
	/* The composer's: scrolls when its choices outgrow the row, 28px buttons. */
	.p-seg.lg {
		overflow-x: auto;
	}
	.p-seg.lg > button {
		height: 28px;
	}
	.p-seg.icons > button {
		width: 28px;
	}
	.p-seg.sm.icons > button {
		width: 20px;
	}
	.hint {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	@media (max-width: 639px) {
		.p-seg.icons > button {
			width: 44px;
			height: 44px;
		}
	}
</style>
