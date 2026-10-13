<script lang="ts" module>
	/** What the canvas settings popover edits. */
	export interface CanvasSettingsValue {
		/** The dotted grid is drawn. */
		grid: boolean;
		/** Dragged and resized blocks snap to the edges and centres of the blocks around them. */
		snap: boolean;
		/** They snap to the grid as well. */
		gridSnap: boolean;
		/** How close (screen px) a dragged block must come to a note before it offers to go into it. */
		mergeReach: number;
	}
</script>

<script lang="ts">
	import Toggle from "../Toggle.svelte";

	interface Props {
		value: CanvasSettingsValue;
		/** One setting changed; the others are as they were. */
		onchange: (change: Partial<CanvasSettingsValue>) => void;
		/** Bounds of the merge distance slider. */
		reachMin?: number;
		reachMax?: number;
	}

	let { value, onchange, reachMin = 1, reachMax = 24 }: Props = $props();

	const ROW = "flex items-center gap-3 py-1.5";
</script>

<div class="flex flex-col gap-0.5" data-canvas-settings>
	<span class="pb-1 text-small font-medium text-fg-muted">Board</span>
	<div class={ROW}>
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			<span class="text-body text-fg">Grid</span>
			<span class="text-small text-fg-muted">Dots behind the blocks</span>
		</span>
		<Toggle checked={value.grid} label="Grid" onchange={(grid) => onchange({ grid })} />
	</div>
	<div class={ROW}>
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			<span class="text-body text-fg">Snap to blocks</span>
			<span class="text-small text-fg-muted">Edges and centres line up. Hold Alt to drag freely.</span>
		</span>
		<Toggle checked={value.snap} label="Snap to blocks" onchange={(snap) => onchange({ snap })} />
	</div>
	<div class={ROW}>
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			<span class="text-body text-fg">Snap to grid</span>
			<span class="text-small text-fg-muted">Corners land on the grid</span>
		</span>
		<Toggle checked={value.gridSnap} label="Snap to grid" onchange={(gridSnap) => onchange({ gridSnap })} />
	</div>
	<label class="flex flex-col gap-1.5 pt-1.5">
		<span class="flex items-baseline justify-between gap-3">
			<span class="text-body text-fg">Merge into a note</span>
			<span class="text-small text-fg-muted" data-merge-reach>within {value.mergeReach}px</span>
		</span>
		<input
			type="range"
			min={reachMin}
			max={reachMax}
			step="1"
			value={value.mergeReach}
			aria-label="Merge distance in pixels"
			class="w-full accent-[var(--accent-text)]"
			oninput={(event) => onchange({ mergeReach: Number(event.currentTarget.value) })}
		/>
		<span class="text-small text-fg-muted">How close a dragged block must come to a note before it offers to go into it.</span>
	</label>
</div>
