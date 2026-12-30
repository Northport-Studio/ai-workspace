<script lang="ts" module>
	/**
	 * How a comment marker sits on what it is about (F50):
	 * - `gutter`: beside a line or a passage of text, in the margin (`top` is its offset in px, from the caller's layout);
	 * - `pin`: on a point of a canvas, a picture or a frame (`x`/`y` are fractions of the surface, 0–1);
	 * - `cell`: in the corner of a table or sheet cell (the caller puts it in the cell).
	 */
	export type CommentAnchorPlacement = "gutter" | "pin" | "cell";
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		placement: CommentAnchorPlacement;
		/** Threads at this place (open ones; resolved ones only when `resolved`). */
		count: number;
		/** Every thread here is resolved: drawn quieter. */
		resolved?: boolean;
		/** Its thread is the one open in the panel. */
		active?: boolean;
		/** What the place is, in words, for its name: "Lines 12–14", "Point on the canvas", "B4". */
		label: string;
		/** `pin`: where on the surface, as fractions. */
		x?: number;
		y?: number;
		/** `gutter`: the offset from the top of the margin, in px. */
		top?: number;
		/** Its number, as a picture's pins are numbered; the count when left out. */
		pin?: number;
		onclick: (anchor: HTMLElement) => void;
	}

	let { placement, count, resolved = false, active = false, label, x = 0, y = 0, top = 0, pin, onclick }: Props = $props();

	const name = $derived(`${label}: ${count} ${resolved ? "resolved " : ""}${count === 1 ? "comment thread" : "comment threads"}`);
	const style = $derived(placement === "pin" ? `left:${Math.min(1, Math.max(0, x)) * 100}%;top:${Math.min(1, Math.max(0, y)) * 100}%` : placement === "gutter" ? `top:${top}px` : undefined);
</script>

<!-- A comment's place on what it is about: a margin marker, a pin, or a cell's corner. Pressing it opens its threads. -->
<button
	type="button"
	data-nodrag="1"
	data-comment-anchor={placement}
	data-active={active || undefined}
	data-resolved={resolved || undefined}
	aria-label={name}
	aria-pressed={active}
	data-tip={label}
	{style}
	class={cx(
		"inline-flex items-center justify-center font-medium tabular-nums transition-colors",
		placement === "pin" && "absolute z-10 h-6 min-w-6 -translate-x-1/2 -translate-y-full rounded-full rounded-bl-none border-2 border-(--panel) px-1.5 text-(length:--text-xs)/(--lh) shadow-(--shadow-2)",
		placement === "gutter" && "absolute right-0 h-5 min-w-5 gap-0.5 rounded-(--r-1) px-1 text-(length:--text-xs)/(--lh)",
		placement === "cell" && "absolute top-0 right-0 size-3 rounded-none [clip-path:polygon(0_0,100%_0,100%_100%)]",
		resolved ? "bg-(--sunken) text-(--text-2)" : active ? "bg-(--accent) text-(--on-accent)" : placement === "gutter" ? "bg-(--accent-soft) text-(--accent-text) hover:bg-(--accent) hover:text-(--on-accent)" : "bg-(--accent) text-(--on-accent)",
	)}
	onclick={(event) => onclick(event.currentTarget)}
>
	{#if placement === "gutter"}
		<Icon name={resolved ? "check" : "message-circle"} size={12} />{count > 1 ? count : ""}
	{:else if placement === "pin"}
		{pin ?? count}
	{/if}
</button>
