<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		checked: boolean;
		label?: string;
		/** The box in px (16 by default); the hit area around it is never under 24px. */
		size?: number;
		disabled?: boolean;
		/** `paper` is used on spec documents; it has the same look as `accent`. */
		tone?: "accent" | "paper";
		onchange?: (checked: boolean) => void;
	}

	let { checked, label, size = 16, disabled = false, tone = "accent", onchange }: Props = $props();
	const hit = $derived(Math.max(24, size + 8));
</script>

<button
	type="button"
	role="checkbox"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(!checked)}
	data-tone={tone}
	style="width:{hit}px;height:{hit}px"
	class={cx("inline-grid flex-none place-items-center rounded-control border-none bg-transparent p-0", disabled && "opacity-50")}
>
	<span
		style="width:{size}px;height:{size}px"
		class={cx(
			"box-border inline-grid place-items-center rounded-control border-[1.5px] transition-colors duration-150",
			checked ? "border-accent bg-accent text-accent-contrast" : "border-gray-9 bg-surface",
		)}
	>
		{#if checked}
			<svg width={size - 4} height={size - 4} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
				<path d="M20 6 9 17l-5-5" />
			</svg>
		{/if}
	</span>
</button>
