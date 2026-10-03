<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		onselect: () => void;
		tone?: "default" | "danger";
		/** Shows a trailing ✓; pass `false` for the unchecked rows of the same group. */
		checked?: boolean;
		disabled?: boolean;
		/** Avatar, icon or colour tile before the label. */
		leading?: Snippet;
		children: Snippet;
	}

	let { onselect, tone = "default", checked, disabled = false, leading, children }: Props = $props();
</script>

<button
	type="button"
	role={checked === undefined ? "menuitem" : "menuitemradio"}
	aria-checked={checked}
	{disabled}
	onclick={() => onselect()}
	class={cx(
		"flex items-center gap-[9px] rounded-[7px] p-[8px] text-left text-[13px] outline-none hover:bg-hover-3 focus-visible:bg-hover-3",
		tone === "danger" ? "text-red-text" : "text-fg",
		disabled && "opacity-50",
	)}
>
	{#if leading}{@render leading()}{/if}
	<span class="min-w-0 flex-1">{@render children()}</span>
	{#if checked !== undefined}<span class="w-[10px] flex-none text-accent-text" aria-hidden="true">{checked ? "✓" : ""}</span>{/if}
</button>
