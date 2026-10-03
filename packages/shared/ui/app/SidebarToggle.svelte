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
		/** A small number on the button's corner: how many open projects the hidden sidebar holds. 0 or omitted: none. `activity` tints it. */
		count?: number;
		/** What the number counts, for the tooltip and screen readers: "3 open projects". */
		countLabel?: string;
		class?: string;
		onclick: () => void;
	}

	let { side, label, open, floating = false, activity = null, count = 0, countLabel, class: klass = "", onclick }: Props = $props();

	const uid = $props.id();
</script>

<button
	type="button"
	title={count > 0 && countLabel ? `${label} · ${countLabel}` : label}
	aria-label={label}
	aria-describedby={count > 0 && countLabel ? uid : undefined}
	aria-expanded={open}
	data-sidebar-toggle={side}
	data-activity={activity ?? undefined}
	data-count={count > 0 ? count : undefined}
	onclick={() => onclick()}
	class={cx(
		"relative inline-grid flex-none place-items-center rounded-[7px] text-fg-3 transition-colors duration-100 hover:text-fg",
		// Floating it looks like the canvas controls it sits beside: the same surface and border, no shadow to fall on a page below.
		floating ? "size-[30px] border border-line-soft bg-surface-3 hover:bg-hover-2" : "size-[26px] border-none bg-transparent hover:bg-white/6",
		klass,
	)}
>
	<Icon name={side === "left" ? "panel-left" : "panel-right"} size={16} />
	{#if count > 0}
		<!-- The ring in the surface's colour lifts the number off the button's border. -->
		<span
			class={cx(
				"absolute right-[-6px] top-[-6px] grid h-[15px] min-w-[15px] place-items-center rounded-full px-[3.5px] font-mono text-[9.5px] font-semibold leading-none ring-2 ring-surface-3",
				activity === "waiting" ? "bg-amber text-bg-deep" : activity === "running" ? "animate-pulse bg-accent text-bg-deep" : "bg-hover-3 text-fg-2",
			)}
			data-sidebar-count
			aria-hidden="true"
		>
			{count > 99 ? "99+" : count}
		</span>
		{#if countLabel}<span id={uid} class="sr-only">{countLabel}</span>{/if}
	{:else if activity}
		<span class="absolute right-[-3px] top-[-3px] grid size-[9px] place-items-center rounded-full bg-surface-3" aria-hidden="true">
			<span class={cx("size-[7px] rounded-full", activity === "waiting" ? "bg-amber" : "animate-pulse bg-accent")}></span>
		</span>
	{/if}
</button>
