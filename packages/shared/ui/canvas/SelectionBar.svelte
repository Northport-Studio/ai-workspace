<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Number of selected blocks (containers excluded). */
		count: number;
		/** Blocks a spec would start from when nothing is selected: the whole canvas. */
		total?: number;
		/** Selected titles joined, or what happens with nothing selected. */
		summary: string;
		disabled?: boolean;
		oncreate: () => void;
		/** Positioning classes from the canvas (the design puts it bottom-right). */
		class?: string;
	}

	let { count, total = 0, summary, disabled = false, oncreate, class: klass = "" }: Props = $props();

	const blocks = (n: number) => `${n} BLOCK${n === 1 ? "" : "S"}`;
	const head = $derived(count > 0 ? `SELECTION · ${blocks(count)}` : total > 0 ? `WHOLE CANVAS · ${blocks(total)}` : "EMPTY CANVAS");
</script>

<div
	class={cx(
		"pointer-events-auto flex max-w-full items-center gap-[10px] rounded-[12px] border bg-surface-3 py-[5px] pl-[14px] pr-[5px] leading-[normal] shadow-toolbar",
		count > 0 ? "border-accent/50" : "border-line-soft",
		klass,
	)}
>
	<div class="flex min-w-0 flex-col gap-[2px]">
		<span class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">{head}</span>
		<span class="max-w-[280px] truncate text-[12px] text-fg-2">{summary}</span>
	</div>
	<button
		type="button"
		{disabled}
		class="whitespace-nowrap rounded-[8px] border-none bg-accent px-[14px] py-[9px] text-[12.5px] font-semibold text-white hover:brightness-110 disabled:opacity-55 disabled:hover:brightness-100"
		onclick={() => oncreate()}
	>
		Create spec →
	</button>
</div>
