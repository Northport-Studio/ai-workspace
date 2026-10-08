<script lang="ts" module>
	export interface TabBarItem {
		value: string;
		label: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import { focusTab, rovingIndex } from "./roving.ts";

	interface Props {
		items: TabBarItem[];
		value: string;
		onchange: (value: string) => void;
		label?: string;
		/** Right-aligned content, e.g. the panel's close button. */
		trailing?: Snippet;
	}

	let { items, value, onchange, label, trailing }: Props = $props();

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next < 0) return;
		event.preventDefault();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}
</script>

<div class="flex items-center gap-[2px] border-b border-line px-[8px] py-[5px]">
	<div role="tablist" aria-label={label} class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
		{#each items as item, i (item.value)}
			{@const active = item.value === value}
			<button
				type="button"
				role="tab"
				aria-selected={active}
				tabindex={active ? 0 : -1}
				onclick={() => !active && onchange(item.value)}
				onkeydown={(e) => keydown(e, i)}
				class={cx(
					"flex-none whitespace-nowrap rounded-control px-[10px] py-[4px] font-mono text-small transition-colors duration-100",
					active ? "bg-surface-hover text-fg" : "text-fg-muted hover:text-fg",
				)}
			>
				{item.label}
			</button>
		{/each}
	</div>
	<div class="flex-1"></div>
	{#if trailing}{@render trailing()}{/if}
</div>
