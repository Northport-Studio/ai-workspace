<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Canvas coordinates of the box the dragged block would take. */
		x: number;
		y: number;
		width: number;
		height: number;
		/** What is being dragged. */
		title: string;
		/** What letting go here does: `Release to place it on the canvas`. */
		hint: string;
		/** `idle`: letting go here changes nothing (it is still over where it came from). */
		tone?: "drop" | "idle";
	}

	let { x, y, width, height, title, hint, tone = "drop" }: Props = $props();
</script>

<!-- Where a block pulled out of a group, or out of a project's frame, would land. It never takes the pointer. -->
<div
	data-drop-ghost
	class={cx(
		"pointer-events-none absolute z-[9] flex flex-col gap-[4px] overflow-hidden rounded-[12px] border-[1.5px] border-dashed px-[12px] py-[10px] leading-[normal] shadow-toolbar transition-colors duration-100",
		tone === "drop" ? "border-accent bg-[color-mix(in_srgb,var(--color-accent)_16%,var(--color-surface-3))]" : "border-line-strong bg-surface-3 opacity-80",
	)}
	style="left:{x}px;top:{y}px;width:{width}px;height:{height}px"
	role="status"
>
	<span class="truncate text-[12.5px] font-semibold text-fg">{title}</span>
	<span class={cx("text-[11px]", tone === "drop" ? "text-accent-text" : "text-fg-4")}>{hint}</span>
</div>
