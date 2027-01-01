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
		/** The option the agent recommends: marked "Recommended", with its reason under the label. */
		recommended?: boolean;
		reason?: string;
		tabindex?: number;
		onclick: () => void;
	}

	let { label, hint, checked = false, disabled = false, framed = false, recommended = false, reason, tabindex, onclick }: Props = $props();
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
		"flex gap-2 text-left text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 disabled:cursor-default",
		recommended ? "items-start" : "items-center",
		framed
			? cx("min-h-9 rounded-(--r-2) border px-3 py-1.5", checked ? (recommended ? "border-ok-text bg-ok-bg" : "border-accent-text bg-accent-subtle") : "border-line bg-(--panel) hover:border-accent-text hover:bg-accent-subtle")
			: "min-h-8 rounded-(--r-2) border-none bg-transparent px-1.5 py-1 hover:bg-(--hover)",
	)}
>
	<span class={cx("grid h-[14px] w-[14px] flex-none place-items-center rounded-full border-[1.5px]", recommended && "mt-[3px]", checked ? "border-accent-text" : "border-line-strong")}>
		{#if checked}<span class="h-[6px] w-[6px] rounded-full bg-accent-text"></span>{/if}
	</span>
	{#if recommended}
		<span class="flex min-w-0 flex-1 flex-col gap-[2px]">
			<span class="flex items-baseline gap-2"><span class="min-w-0 flex-1 font-semibold">{label}</span><span class="flex-none text-(length:--text-sm)/(--lh) font-semibold text-ok-text" data-option-recommended>Recommended</span></span>
			{#if reason}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{reason}</span>{/if}
		</span>
	{:else}
		<span class="min-w-0 flex-1">{label}</span>
	{/if}
	{#if hint}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden">{hint}</span>{/if}
</button>
