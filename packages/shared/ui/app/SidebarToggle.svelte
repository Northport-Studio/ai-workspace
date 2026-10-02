<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Which sidebar the button is for: the icon marks that side of the window. */
		side: "left" | "right";
		/** Accessible name and tooltip: "Hide sidebar", "Show chat"… */
		label: string;
		/** The sidebar is on screen (the button hides it). */
		open: boolean;
		/** Stands on its own over the content (canvas, toolbars) instead of inside a sidebar. */
		floating?: boolean;
		/** Something is happening in the hidden sidebar: `running` an agent at work, `waiting` one that needs an answer. */
		activity?: "running" | "waiting" | null;
		class?: string;
		onclick: () => void;
	}

	let { side, label, open, floating = false, activity = null, class: klass = "", onclick }: Props = $props();
</script>

<button
	type="button"
	title={label}
	aria-label={label}
	aria-expanded={open}
	data-sidebar-toggle={side}
	data-activity={activity ?? undefined}
	onclick={() => onclick()}
	class={cx(
		"relative inline-grid flex-none place-items-center rounded-[7px] text-fg-3 transition-colors duration-100 hover:text-fg",
		// Floating it looks like the canvas controls it sits beside: the same surface and border, no shadow to fall on a page below.
		floating ? "size-[30px] border border-line-soft bg-surface-3 hover:bg-hover-2" : "size-[26px] border-none bg-transparent hover:bg-white/6",
		klass,
	)}
>
	<Icon name={side === "left" ? "panel-left" : "panel-right"} size={16} />
	{#if activity}
		<span class="absolute right-[-3px] top-[-3px] grid size-[9px] place-items-center rounded-full bg-surface-3" aria-hidden="true">
			<span class={cx("size-[7px] rounded-full", activity === "waiting" ? "bg-amber" : "animate-pulse bg-accent")}></span>
		</span>
	{/if}
</button>
