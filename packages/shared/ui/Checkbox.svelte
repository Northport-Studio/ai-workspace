<script lang="ts">
	import type { ControlState } from "./Button.svelte";

	interface Props {
		checked: boolean;
		/** Some of what it stands for are checked (a "select all" over a partial selection): a dash, `aria-checked="mixed"`. Choosing it calls `onchange(true)`. */
		mixed?: boolean;
		label?: string;
		/** The box in px (Pane's 14 when left out); the hit area around it is never under 24px. */
		size?: number;
		disabled?: boolean;
		/** `paper` is used on spec documents; it has the same look as `accent`. */
		tone?: "accent" | "paper";
		/** The design system's state sheets: draw hover or focus without the pointer. */
		show?: ControlState;
		onchange?: (checked: boolean) => void;
	}

	let { checked, mixed = false, label, size, disabled = false, tone = "accent", show, onchange }: Props = $props();
	const hit = $derived(Math.max(24, (size ?? 14) + 8));
</script>

<!-- Pane's `.p-check` on a button (`role="checkbox"`), not a hidden input: callers place it alone in rows and
     headers, with the name in `label`. The hit area grows around the box to 24px. -->
<button
	type="button"
	role="checkbox"
	aria-checked={mixed ? "mixed" : checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(mixed ? true : !checked)}
	data-tone={tone}
	style:width="{hit}px"
	style:height="{hit}px"
	class={["p-check", disabled && "is-disabled", show === "hover" && "is-hover", show === "focus" && "is-focus"]}
>
	<span class={["p-box", checked && !mixed && "on", mixed && "mixed"]} style:width={size ? `${size}px` : undefined} style:height={size ? `${size}px` : undefined}></span>
</button>

<style>
	.p-check {
		justify-content: center;
		flex: none;
		padding: 0;
		border: 0;
		background: transparent;
		border-radius: var(--r-2);
	}
	.p-check:focus-visible {
		outline: none;
	}
	.p-check:focus-visible .p-box {
		box-shadow:
			inset 0 0 0 1px var(--line-strong),
			var(--focus);
	}
	.p-check:disabled .p-box {
		opacity: 0.45;
	}
</style>
