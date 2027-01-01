<script lang="ts">
	/*
	 * Pane's AppShell (`.p-shell`, F36): the desktop frame's grid. The rail on the left, the sidebar beside it (none:
	 * folded, or drawn over the main area by the app), the main area, the agent panel on the right, and the status bar
	 * along the foot; a title bar across the top when given (`.p-titlebar`, the desktop app). Each part is the caller's:
	 * the grid only gives them their places (`grid-area` rail, side, main, agent, status, title) and their widths.
	 * Stateless: the app keeps the widths and what is open.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		/** `.p-rail`. */
		rail: Snippet;
		/** `.p-sidebar` and anything else in its column (its resize handle). None: the column goes. */
		sidebar?: Snippet;
		/** `.p-main`. */
		main: Snippet;
		/** The right column (`.p-agentpanel`, or the app's right panel in grid-area `agent`). None: the column goes. */
		agentPanel?: Snippet;
		/** `.p-statusbar`. None: no status row. */
		statusbar?: Snippet;
		/** `.p-titlebar`, across the top. */
		titlebar?: Snippet;
		/** The sidebar's and the right column's widths, in pixels. */
		sidebarWidth?: number;
		agentWidth?: number;
		/** In a box of its own (a catalog frame): its height, not the window's. */
		contained?: boolean;
		/** On the frame, for tests and styles that look it up: `{ "data-shell": "wide" }`. */
		data?: Record<string, string>;
		class?: string;
	}

	let { rail, sidebar, main, agentPanel, statusbar, titlebar, sidebarWidth = 232, agentWidth = 360, contained = false, data = {}, class: klass = "" }: Props = $props();

	const style = $derived.by(() => {
		const row = ["rail", sidebar ? "side" : null, "main", agentPanel ? "agent" : null].filter((a): a is string => !!a);
		const columns = ["48px", sidebar ? `${sidebarWidth}px` : null, "minmax(0, 1fr)", agentPanel ? `${agentWidth}px` : null].filter(Boolean).join(" ");
		const rows = [titlebar ? "34px" : null, "minmax(0, 1fr)", statusbar ? "24px" : null].filter(Boolean).join(" ");
		const areas = [titlebar ? row.map(() => "title") : null, row, statusbar ? row.map(() => "status") : null]
			.filter((r): r is string[] => !!r)
			.map((r) => `"${r.join(" ")}"`)
			.join(" ");
		return `grid-template-columns: ${columns}; grid-template-rows: ${rows}; grid-template-areas: ${areas};`;
	});
</script>

<div class={["p-shell", { contained, "has-title": !!titlebar, "has-agent": !!agentPanel, "no-side": !sidebar }, klass]} {style} {...data}>
	{@render titlebar?.()}
	{@render rail()}
	{@render sidebar?.()}
	{@render main()}
	{@render agentPanel?.()}
	{@render statusbar?.()}
</div>
