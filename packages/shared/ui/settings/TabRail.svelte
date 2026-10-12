<script lang="ts" module>
	export interface TabRailItem {
		value: string;
		label: string;
		/** Counter after the label (closed projects, processes). */
		count?: number | string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import { focusTab, rovingIndex } from "../controls/roving.ts";

	interface Props {
		items: TabRailItem[];
		value: string;
		onchange: (value: string) => void;
		label: string;
		/** `rail` is the column on the left of a wide dialog; `strip` the scrolling row on top of a narrow one; `auto` is a strip below 640px and a rail above. */
		layout?: "auto" | "rail" | "strip";
		/** The id each tab gets is `<idPrefix>-tab-<value>`, for the panel's `aria-labelledby`. */
		idPrefix?: string;
	}

	let { items, value, onchange, label, layout = "auto", idPrefix = "settings" }: Props = $props();

	let list = $state<HTMLElement>();
	/** `aria-controls` only names the panel once it is on the page. */
	let panel = $state(false);
	$effect(() => {
		void value;
		panel = !!document.getElementById(`${idPrefix}-panel`);
	});

	// The strip scrolls: the tab that is on stays in sight (without moving anything else on the page).
	// Measured again when the strip changes size (a web font arriving widens the labels).
	$effect(() => {
		const strip = list;
		const current = value;
		if (!strip) return;
		const reveal = () => {
			const active = strip.querySelector<HTMLElement>(`[data-tab="${current}"]`);
			if (!active || strip.scrollWidth <= strip.clientWidth) return;
			const box = strip.getBoundingClientRect();
			const tab = active.getBoundingClientRect();
			if (tab.left < box.left) strip.scrollLeft -= box.left - tab.left + 10;
			else if (tab.right > box.right) strip.scrollLeft += tab.right - box.right + 10;
		};
		reveal();
		const observer = new ResizeObserver(reveal);
		observer.observe(strip);
		for (const tab of strip.children) observer.observe(tab);
		return () => observer.disconnect();
	});

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next < 0) return;
		event.preventDefault();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}

	// A rail (vertical) marks the current tab with a lichen fill; a strip (horizontal) with a 2px olive underline (never lichen on white).
	const RAIL = "w-[184px] flex-col gap-0.5 overflow-y-auto border-r border-line p-2";
	const STRIP = "flex-row gap-1 overflow-x-auto border-b border-line px-2";
	const AUTO = "max-sm:flex-row max-sm:gap-1 max-sm:overflow-x-auto max-sm:border-b max-sm:px-2 sm:w-[184px] sm:flex-col sm:gap-0.5 sm:overflow-y-auto sm:border-r sm:p-2 border-line";
	const RAIL_TAB = "min-h-9 w-full rounded-control px-2.5 py-1.5";
	const STRIP_TAB = "-mb-px h-10 flex-none border-b-2 px-2.5";
	const RAIL_ON = "bg-accent font-semibold text-accent-contrast";
	const RAIL_OFF = "text-fg-muted hover:bg-surface-hover hover:text-fg";
	const STRIP_ON = "border-accent-text font-semibold text-fg";
	const STRIP_OFF = "border-transparent text-fg-muted hover:text-fg";
	const AUTO_TAB = "max-sm:-mb-px max-sm:h-10 max-sm:flex-none max-sm:border-b-2 max-sm:px-2.5 sm:min-h-9 sm:w-full sm:rounded-control sm:px-2.5 sm:py-1.5";
	const AUTO_ON = "font-semibold max-sm:border-accent-text max-sm:text-fg sm:bg-accent sm:text-accent-contrast";
	const AUTO_OFF = "text-fg-muted hover:text-fg max-sm:border-transparent sm:hover:bg-surface-hover";
	/** A count on the lichen fill takes the fill's dark text. */
	const countClass = (active: boolean) => (!active || layout === "strip" ? "text-fg-muted" : layout === "rail" ? "text-accent-contrast" : "text-fg-muted sm:text-accent-contrast");
	const tabClass = (active: boolean) =>
		layout === "rail" ? cx(RAIL_TAB, active ? RAIL_ON : RAIL_OFF) : layout === "strip" ? cx(STRIP_TAB, active ? STRIP_ON : STRIP_OFF) : cx(AUTO_TAB, active ? AUTO_ON : AUTO_OFF);
</script>

<div bind:this={list} role="tablist" aria-label={label} aria-orientation={layout === "rail" ? "vertical" : layout === "strip" ? "horizontal" : undefined} class={cx("flex flex-none bg-surface", layout === "rail" ? RAIL : layout === "strip" ? STRIP : AUTO)}>
	{#each items as item, i (item.value)}
		{@const active = item.value === value}
		<button
			type="button"
			role="tab"
			id="{idPrefix}-tab-{item.value}"
			aria-selected={active}
			aria-controls={panel ? `${idPrefix}-panel` : undefined}
			tabindex={active ? 0 : -1}
			data-tab={item.value}
			onclick={() => !active && onchange(item.value)}
			onkeydown={(e) => keydown(e, i)}
			class={cx("flex items-center gap-2 whitespace-nowrap text-left text-small transition-colors duration-150 focus-visible:-outline-offset-2", tabClass(active))}
		>
			<span class="min-w-0 flex-1 truncate">{item.label}</span>
			{#if item.count !== undefined && item.count !== ""}<span class={cx("flex-none text-small font-normal", countClass(active))}>{item.count}</span>{/if}
		</button>
	{/each}
</div>
