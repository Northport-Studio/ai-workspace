<script lang="ts" module>
	/** A pane: what `pane` renders, by its id. */
	export interface PaneGridLeaf {
		kind: "pane";
		id: string;
	}
	/** Panes side by side (`x`, columns) or one above another (`y`, rows), each with its share of the room. */
	export interface PaneGridSplit {
		kind: "split";
		id: string;
		axis: "x" | "y";
		children: PaneGridNode[];
		sizes: number[];
	}
	export type PaneGridNode = PaneGridLeaf | PaneGridSplit;
</script>

<script lang="ts">
	/*
	 * Split panes laid out: rows and columns of panes, as deep as the tree goes, with a line between each two that
	 * moves to resize them (by pointer, or arrow keys when it has focus). Each pane is `data-pane={id}` and is drawn by
	 * `pane`; each line is `data-pane-line` with its split and index, where a drag can drop a new pane. While
	 * `dragging`, the lines take the pointer from further away.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		tree: PaneGridNode;
		/** A drag is on: lines are easier to hold. */
		dragging?: boolean;
		pane: Snippet<[string]>;
		/** Line `index` of `split` moved: `share` is the first pane's part of the two it parts (0–1). */
		onresize?: (split: string, index: number, share: number) => void;
		/** A line was let go. */
		onresizeend?: () => void;
		class?: string;
	}

	let { tree, dragging = false, pane, onresize, onresizeend, class: klass = "" }: Props = $props();
	/** The line being moved: a cover over the page takes the pointer from frames while it moves. */
	let moving = $state<"x" | "y" | null>(null);
	const STEP = 0.05;

	function pairOf(line: HTMLElement, axis: "x" | "y") {
		const before = line.previousElementSibling?.getBoundingClientRect();
		const after = line.nextElementSibling?.getBoundingClientRect();
		if (!before || !after) return null;
		return axis === "x" ? { start: before.left, size: after.right - before.left } : { start: before.top, size: after.bottom - before.top };
	}

	function press(event: PointerEvent, split: PaneGridSplit, index: number) {
		if (event.button !== 0) return;
		const line = event.currentTarget as HTMLElement;
		const pair = pairOf(line, split.axis);
		if (!pair || pair.size <= 0) return;
		event.preventDefault();
		line.setPointerCapture(event.pointerId);
		moving = split.axis;
		const move = (at: PointerEvent) => onresize?.(split.id, index, ((split.axis === "x" ? at.clientX : at.clientY) - pair.start) / pair.size);
		const stop = () => {
			moving = null;
			line.removeEventListener("pointermove", move);
			line.removeEventListener("pointerup", stop);
			line.removeEventListener("pointercancel", stop);
			onresizeend?.();
		};
		line.addEventListener("pointermove", move);
		line.addEventListener("pointerup", stop);
		line.addEventListener("pointercancel", stop);
	}

	const shareOf = (split: PaneGridSplit, index: number) => {
		const a = split.sizes[index - 1] ?? 0;
		const b = split.sizes[index] ?? 0;
		return a + b > 0 ? a / (a + b) : 0.5;
	};

	function key(event: KeyboardEvent, split: PaneGridSplit, index: number) {
		const less = split.axis === "x" ? "ArrowLeft" : "ArrowUp";
		const more = split.axis === "x" ? "ArrowRight" : "ArrowDown";
		if (event.key !== less && event.key !== more) return;
		event.preventDefault();
		onresize?.(split.id, index, shareOf(split, index) + (event.key === more ? STEP : -STEP));
		onresizeend?.();
	}
</script>

{#snippet node(at: PaneGridNode, size: number)}
	{#if at.kind === "pane"}
		<div class="relative flex min-h-0 min-w-0 flex-col overflow-hidden" style="flex: {size} 1 0px" data-pane={at.id}>{@render pane(at.id)}</div>
	{:else}
		<div class={["flex min-h-0 min-w-0", at.axis === "x" ? "flex-row" : "flex-col"]} style="flex: {size} 1 0px" data-pane-split={at.id} data-axis={at.axis}>
			{#each at.children as child, index (child.id)}
				{#if index > 0}
					<!-- A focusable separator with a value is a widget (WAI-ARIA window splitter): arrow keys move it. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
					<div
						class={["group/line relative z-10 flex-none bg-line focus-visible:bg-accent focus-visible:outline-none", at.axis === "x" ? "w-px cursor-col-resize" : "h-px cursor-row-resize"]}
						role="separator"
						tabindex="0"
						aria-label="Resize panes"
						aria-orientation={at.axis === "x" ? "vertical" : "horizontal"}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(shareOf(at, index) * 100)}
						data-pane-line
						data-split={at.id}
						data-index={index}
						data-axis={at.axis}
						onpointerdown={(event) => press(event, at, index)}
						onkeydown={(event) => key(event, at, index)}
					>
						<span class={["absolute group-hover/line:bg-accent/60", at.axis === "x" ? (dragging ? "inset-y-0 -left-4 w-8" : "inset-y-0 -left-1 w-2") : dragging ? "inset-x-0 -top-4 h-8" : "inset-x-0 -top-1 h-2", moving === at.axis && "bg-accent/60"]} aria-hidden="true"></span>
					</div>
				{/if}
				{@render node(child, at.sizes[index] ?? 1)}
			{/each}
		</div>
	{/if}
{/snippet}

<div class={["flex min-h-0 min-w-0 flex-1", klass]} data-pane-grid>
	{@render node(tree, 1)}
</div>
{#if moving}<div class={["fixed inset-0 z-50", moving === "x" ? "cursor-col-resize" : "cursor-row-resize"]} aria-hidden="true"></div>{/if}
