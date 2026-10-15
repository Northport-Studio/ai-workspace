<script lang="ts">
	import { ResizeHandle, SplitPane } from "@yard/shared/ui";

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
	<div class="flex overflow-hidden rounded-panel border border-line bg-bg {horizontal ? 'h-[140px]' : 'h-[200px] flex-col'}">
		<div class="flex-none bg-bg p-2.5 text-small text-fg-muted" style={horizontal ? `width:${current}px` : `height:${current}px`}>{horizontal ? "Sidebar" : "Canvas"}, {current}px</div>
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
		<div class="min-h-0 min-w-0 flex-1 p-2.5 text-small text-fg-muted">{horizontal ? "Canvas" : "Bottom panel"}</div>
	</div>
{:else}
	<div class="overflow-hidden rounded-panel border border-line bg-bg {horizontal ? 'h-[150px]' : 'h-[200px]'}">
		<SplitPane direction={direction as "horizontal"} fixed={fixed as "first"} size={current} {min} {max} label="Resize panes" onresize={(v) => (current = v)}>
			{#snippet first()}<div class="canvas-dots h-full p-2.5 text-small text-fg-muted">{fixed === "first" ? `Fixed, ${current}px` : "Flexible"}</div>{/snippet}
			{#snippet second()}<div class="h-full bg-surface p-3 text-small text-fg-muted">{fixed === "second" ? `Fixed, ${current}px` : "Flexible"} ({min} to {max})</div>{/snippet}
		</SplitPane>
	</div>
{/if}
