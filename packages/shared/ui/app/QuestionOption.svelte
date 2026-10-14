<script lang="ts">
	/* One option of an agent's question, as a radio: in the chat's QuestionsCard, and framed in a doc's question (DocQuestion). */
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		/** Why it might be the one, at the right: "screens.md does this today". */
		hint?: string;
		checked?: boolean;
		disabled?: boolean;
		/** A bordered row of its own, as the options of a question in a doc are. */
		framed?: boolean;
		tabindex?: number;
		onclick: () => void;
	}

	let { label, hint, checked = false, disabled = false, framed = false, tabindex, onclick }: Props = $props();
</script>

<button
	type="button"
	role="radio"
	aria-checked={checked}
	{tabindex}
	{disabled}
	{onclick}
	data-option={label}
	class={cx(
		"flex items-center gap-2 text-left text-body text-fg transition-colors duration-150 disabled:cursor-default",
		framed
			? cx("min-h-9 rounded-control border px-3 py-1.5", checked ? "border-accent-text bg-accent-subtle" : "border-line bg-surface hover:border-accent-text hover:bg-accent-subtle")
			: "min-h-8 rounded-control border-none bg-transparent px-1.5 py-1 hover:bg-surface-hover",
	)}
>
	<span class={cx("grid h-[14px] w-[14px] flex-none place-items-center rounded-full border-[1.5px]", checked ? "border-accent-text" : "border-line-strong")}>
		{#if checked}<span class="h-[6px] w-[6px] rounded-full bg-accent-text"></span>{/if}
	</span>
	<span class="min-w-0 flex-1">{label}</span>
	{#if hint}<span class="flex-none text-small text-fg-muted max-sm:hidden">{hint}</span>{/if}
</button>
