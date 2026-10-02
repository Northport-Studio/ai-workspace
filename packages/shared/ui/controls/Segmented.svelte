<script lang="ts" module>
	export interface SegmentedItem {
		value: string;
		label: string;
		/** Trailing mono key hint, e.g. `V` / `H` on the canvas mode switch. */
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
	class={cx("inline-flex flex-none gap-[2px] p-[3px]", variant === "inset" ? "rounded-[9px] bg-input" : "rounded-[10px] border border-line-soft bg-surface-3")}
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
				"flex items-center gap-[7px] whitespace-nowrap rounded-[7px] text-[12px] leading-[1.3] transition-colors duration-100",
				variant === "inset" ? "px-[11px] py-[5px]" : "px-[10px] py-[6px]",
				active ? "bg-hover-3 text-fg" : variant === "inset" ? "text-fg-4 hover:text-fg" : "text-fg-3 hover:text-fg",
			)}
		>
			{item.label}
			{#if item.hint}<span class="font-mono text-[10px] text-fg-6">{item.hint}</span>{/if}
		</button>
	{/each}
</div>
