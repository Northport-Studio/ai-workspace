<script lang="ts" module>
	export interface SegmentedItem {
		value: string;
		label: string;
		/** Trailing key hint, e.g. `V` / `H` on the canvas mode switch. */
		hint?: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import { focusTab, rovingIndex } from "./roving.ts";

	interface Props {
		items: SegmentedItem[];
		value: string;
		onchange: (value: string) => void;
		/** `inset` sits in a toolbar (container tabs); `raised` floats on the canvas (Select / Hand). */
		variant?: "inset" | "raised";
		label?: string;
	}

	let { items, value, onchange, variant = "inset", label }: Props = $props();

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next < 0) return;
		event.preventDefault();
		focusTab(event.currentTarget as HTMLElement, next);
		if (items[next]!.value !== value) onchange(items[next]!.value);
	}
</script>

<div
	role="tablist"
	aria-label={label}
	class={cx("inline-flex flex-none gap-0.5 rounded-panel p-0.5", variant === "inset" ? "bg-bg-subtle" : "border border-line bg-surface")}
>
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
				"flex h-8 items-center gap-2 whitespace-nowrap rounded-control px-3 text-small transition-colors duration-150",
				active ? "bg-surface-active font-medium text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg",
			)}
		>
			{item.label}
			{#if item.hint}<span class="font-mono text-small text-fg-muted">{item.hint}</span>{/if}
		</button>
	{/each}
</div>
