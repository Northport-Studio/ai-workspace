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
		"inline-grid flex-none place-items-center rounded-[4px] border-[1.5px] p-0 text-[10px] leading-none text-white",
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
