<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		description?: string;
		selected: boolean;
		disabled?: boolean;
		/** Title in mono 13px/600 (runner names). */
		mono?: boolean;
		/** `radio` draws the radio dot; `none` leaves the lead to the `lead` snippet (or nothing). */
		leading?: "radio" | "none";
		/** Replaces the radio dot, e.g. a status dot. */
		lead?: Snippet;
		/** Right-aligned content: a kind badge or a short note. */
		trailing?: Snippet;
		onselect: () => void;
	}

	let { title, description, selected, disabled = false, mono = false, leading = "radio", lead, trailing, onselect }: Props = $props();
</script>

<button
	type="button"
	role="radio"
	aria-checked={selected}
	{disabled}
	onclick={() => onselect()}
	class={cx(
		"flex w-full items-center gap-[12px] rounded-[10px] border-[1.5px] px-[12px] py-[11px] text-left text-fg transition-colors duration-100",
		selected ? "border-accent bg-accent/8" : "border-line-soft bg-input",
		disabled && "opacity-50",
	)}
>
	{#if lead}
		{@render lead()}
	{:else if leading === "radio"}
		<span
			class={cx(
				"box-content h-[14px] w-[14px] flex-none rounded-full border-[1.5px] shadow-[inset_0_0_0_3px_var(--color-surface)]",
				selected ? "border-accent bg-accent" : "border-line-check bg-transparent",
			)}
		></span>
	{/if}
	<span class="flex min-w-0 flex-1 flex-col gap-[2px]">
		<span class={mono ? "font-mono text-[13px] font-semibold" : "text-[14px] font-medium"}>{title}</span>
		{#if description}<span class={cx("text-fg-4", mono ? "text-[11.5px]" : "text-[12px]")}>{description}</span>{/if}
	</span>
	{#if trailing}{@render trailing()}{/if}
</button>
