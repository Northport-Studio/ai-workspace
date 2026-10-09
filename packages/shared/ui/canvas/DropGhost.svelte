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
		"pointer-events-none absolute z-[9] flex flex-col gap-1 overflow-hidden rounded-panel border-2 border-dashed px-3 py-2.5 transition-colors duration-150",
		tone === "drop" ? "border-focus bg-accent-subtle" : "border-line-strong bg-surface",
	)}
	style="left:{x}px;top:{y}px;width:{width}px;height:{height}px"
	role="status"
>
	<span class="truncate text-body font-semibold text-fg">{title}</span>
	<span class={cx("text-small", tone === "drop" ? "text-fg" : "text-fg-muted")}>{hint}</span>
</div>
