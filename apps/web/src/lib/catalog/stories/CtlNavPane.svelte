<script lang="ts">
	import { ResizeHandle } from "@yard/shared/ui";

	let {
		kind = "ResizeHandle",
		direction = "horizontal",
		size = 250,
		min = 180,
		max = 420,
		fixed = "second",
		strong = false,
	}: { kind?: string; direction?: string; size?: number; min?: number; max?: number; fixed?: string; strong?: boolean } = $props();

	let current = $state(250);
	let start = 250;
	$effect(() => {
		current = size;
	});
	const horizontal = $derived(direction === "horizontal");
</script>

{#if kind === "ResizeHandle"}
	<div class="flex overflow-hidden rounded-(--r-3) border border-line bg-bg {horizontal ? 'h-[140px]' : 'h-[200px] flex-col'}">
		<div class="flex-none bg-bg p-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)" style={horizontal ? `width:${current}px` : `height:${current}px`}>{horizontal ? "Sidebar" : "Canvas"}, {current}px</div>
		<ResizeHandle
			direction={direction as "horizontal"}
			side={horizontal ? "right" : "left"}
			{strong}
			label="Resize"
			value={current}
			{min}
			{max}
			ondragstart={() => (start = current)}
			ondrag={(d) => (current = Math.min(max, Math.max(min, start + d)))}
		/>
		<div class="min-h-0 min-w-0 flex-1 p-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{horizontal ? "Canvas" : "Bottom panel"}</div>
	</div>
{/if}
