<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		description?: string;
		selected: boolean;
		disabled?: boolean;
		/** Title in mono (identifiers such as runner names). */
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
		"flex min-h-11 w-full items-center gap-3 rounded-panel border px-3 py-2.5 text-left text-fg transition-colors duration-150",
		selected ? "border-accent-text bg-accent-subtle" : "border-line-strong bg-surface hover:bg-surface-hover",
		disabled && "opacity-50",
	)}
>
	{#if lead}
		{@render lead()}
	{:else if leading === "radio"}
		<span class={cx("box-border grid h-4 w-4 flex-none place-items-center rounded-full border-[1.5px] bg-surface", selected ? "border-accent-text" : "border-gray-9")} aria-hidden="true">
			{#if selected}<span class="h-2 w-2 rounded-full bg-accent-text"></span>{/if}
		</span>
	{/if}
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class={mono ? "font-mono text-small font-medium" : "text-body font-medium"}>{title}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
	</span>
	{#if trailing}{@render trailing()}{/if}
</button>
