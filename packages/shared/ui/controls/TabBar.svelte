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

<div class="flex items-center gap-1 border-b border-line px-2">
	<div role="tablist" aria-label={label} class="flex min-w-0 items-stretch gap-1 self-stretch overflow-x-auto">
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
					// The current tab: an accent underline 2px thick, on the bar's bottom border.
					"-mb-px flex h-10 flex-none items-center whitespace-nowrap border-b-2 px-2.5 text-small transition-colors duration-150 focus-visible:-outline-offset-2",
					active ? "border-accent-text font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg",
				)}
			>
				{item.label}
			</button>
		{/each}
	</div>
	<div class="flex-1"></div>
	{#if trailing}{@render trailing()}{/if}
</div>
