<script lang="ts">
	import type { ControlState } from "./Button.svelte";
	import { cx } from "./cx.ts";

	interface Props {
		checked: boolean;
		/** Some of what it stands for are checked (a "select all" over a partial selection): a dash, `aria-checked="mixed"`. Choosing it calls `onchange(true)`. */
		mixed?: boolean;
		label?: string;
		/** The box in px (16 by default); the hit area around it is never under 24px. */
		size?: number;
		disabled?: boolean;
		/** `paper` is used on spec documents; it has the same look as `accent`. */
		tone?: "accent" | "paper";
		/** The design system's state sheets: draw hover or focus without the pointer. */
		show?: ControlState;
		onchange?: (checked: boolean) => void;
	}

	let { checked, mixed = false, label, size = 16, disabled = false, tone = "accent", show, onchange }: Props = $props();
	const hit = $derived(Math.max(24, size + 8));
	const on = $derived(checked || mixed);
</script>

<!-- 4px corners (`rounded-check`): the 6px control radius reads as a circle at 16px, and a checkbox must never look like a radio. -->
<button
	type="button"
	role="checkbox"
	aria-checked={mixed ? "mixed" : checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(mixed ? true : !checked)}
	data-tone={tone}
	data-show-state={show}
	style="width:{hit}px;height:{hit}px"
	class={cx("group inline-grid flex-none place-items-center rounded-control border-none bg-transparent p-0", disabled && "opacity-50")}
>
	<span
		style="width:{size}px;height:{size}px"
		class={cx(
			"box-border inline-grid place-items-center rounded-check border-[1.5px] transition-colors",
			on ? "border-accent-text bg-accent-text text-bg" : "border-fg-muted bg-surface group-enabled:group-hover:border-fg",
		)}
	>
		{#if mixed}
			<svg width={size - 4} height={size - 4} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" aria-hidden="true" focusable="false">
				<path d="M5 12h14" />
			</svg>
		{:else if checked}
			<svg width={size - 4} height={size - 4} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
				<path d="M20 6 9 17l-5-5" />
			</svg>
		{/if}
	</span>
</button>
