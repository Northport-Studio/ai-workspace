<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Number of selected blocks (containers excluded). */
		count: number;
		/** Selected titles joined, or the empty hint. */
		summary: string;
		disabled?: boolean;
		oncreate: () => void;
		/** Positioning classes from the canvas (the design puts it bottom-right). */
		class?: string;
	}

	let { count, summary, disabled = false, oncreate, class: klass = "" }: Props = $props();

	const head = $derived(count > 0 ? `SELECTION · ${count} BLOCK${count > 1 ? "S" : ""}` : "NO SELECTION");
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
		class={cx(
			"whitespace-nowrap rounded-[8px] border-none px-[14px] py-[9px] text-[12.5px] font-semibold text-white disabled:opacity-55",
			count > 0 ? "bg-accent hover:brightness-110" : "bg-off",
		)}
		onclick={() => oncreate()}
	>
		Create spec →
	</button>
</div>
