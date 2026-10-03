<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		checked: boolean;
		label?: string;
		size?: number;
		disabled?: boolean;
		/** Green fill on paper documents (spec criteria). */
		tone?: "accent" | "paper";
		onchange?: (checked: boolean) => void;
	}

	let { checked, label, size = 16, disabled = false, tone = "accent", onchange }: Props = $props();
</script>

<button
	type="button"
	role="checkbox"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(!checked)}
	style="width:{size}px;height:{size}px"
	class={cx(
		// The size is the inside of the box; the 1.5px border sits around it, as in the design.
		"box-content inline-grid flex-none place-items-center rounded-[4px] border-[1.5px] p-0 leading-none",
		// The tick is the paper's own colour on the green, so it reads on a light and on a dark sheet.
		tone === "accent" ? "text-white" : "text-paper",
		size >= 16 ? "text-[10px]" : size >= 15 ? "text-[9.5px]" : "text-[9px]",
		tone === "accent"
			? checked
				? "border-accent bg-accent"
				: "border-line-check bg-transparent"
			: checked
				? "border-paper-green bg-paper-green"
				: "border-paper-check bg-transparent",
		disabled && "opacity-50",
	)}
>
	{checked ? "✓" : ""}
</button>
