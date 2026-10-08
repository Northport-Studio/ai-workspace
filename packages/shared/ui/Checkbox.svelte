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
		"box-content inline-grid flex-none place-items-center rounded-control border-[1.5px] p-0 leading-none",
		// The tick is the paper's own colour on the green, so it reads on a light and on a dark sheet.
		tone === "accent" ? "text-fg" : "text-bg",
		size >= 16 ? "text-small" : size >= 15 ? "text-small" : "text-small",
		tone === "accent"
			? checked
				? "border-accent bg-accent"
				: "border-line-strong bg-transparent"
			: checked
				? "border-ok bg-ok"
				: "border-line-strong bg-transparent",
		disabled && "opacity-50",
	)}
>
	{checked ? "✓" : ""}
</button>
