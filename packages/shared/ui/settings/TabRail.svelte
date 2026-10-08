<script lang="ts" module>
	export interface TabRailItem {
		value: string;
		label: string;
		/** Mono counter after the label (closed projects, processes). */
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

	// The strip scrolls: the tab that is on stays in sight (without moving anything else on the page).
	$effect(() => {
		const active = list?.querySelector<HTMLElement>(`[data-tab="${value}"]`);
		if (!list || !active || list.scrollWidth <= list.clientWidth) return;
		const left = active.offsetLeft - list.offsetLeft;
		if (left < list.scrollLeft) list.scrollLeft = left - 10;
		else if (left + active.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + active.offsetWidth - list.clientWidth + 10;
	});

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next < 0) return;
		event.preventDefault();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}

	const RAIL = "w-[176px] flex-col gap-[2px] overflow-y-auto border-r border-line p-[10px]";
	const STRIP = "flex-row gap-[2px] overflow-x-auto border-b border-line px-[10px] py-[7px]";
	const AUTO = "max-sm:flex-row max-sm:gap-[2px] max-sm:overflow-x-auto max-sm:border-b max-sm:px-[10px] max-sm:py-[7px] sm:w-[176px] sm:flex-col sm:gap-[2px] sm:overflow-y-auto sm:border-r sm:p-[10px] border-line";
	const tabShape = $derived(layout === "rail" ? "w-full px-[10px] py-[7px]" : layout === "strip" ? "flex-none px-[11px] py-[6px]" : "max-sm:flex-none max-sm:px-[11px] max-sm:py-[6px] sm:w-full sm:px-[10px] sm:py-[7px]");
</script>

<div bind:this={list} role="tablist" aria-label={label} aria-orientation={layout === "rail" ? "vertical" : layout === "strip" ? "horizontal" : undefined} class={cx("flex flex-none bg-surface", layout === "rail" ? RAIL : layout === "strip" ? STRIP : AUTO)}>
	{#each items as item, i (item.value)}
		{@const active = item.value === value}
		<button
			type="button"
			role="tab"
			id="{idPrefix}-tab-{item.value}"
			aria-selected={active}
			aria-controls="{idPrefix}-panel"
			tabindex={active ? 0 : -1}
			data-tab={item.value}
			onclick={() => !active && onchange(item.value)}
			onkeydown={(e) => keydown(e, i)}
			class={cx("flex items-center gap-[8px] whitespace-nowrap rounded-panel text-left text-small transition-colors duration-100", tabShape, active ? "bg-surface-hover text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg")}
		>
			<span class="min-w-0 flex-1 truncate">{item.label}</span>
			{#if item.count !== undefined && item.count !== ""}<span class="flex-none font-mono text-small text-fg-muted">{item.count}</span>{/if}
		</button>
	{/each}
</div>
