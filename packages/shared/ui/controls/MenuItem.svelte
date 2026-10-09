<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		onselect: () => void;
		tone?: "default" | "danger";
		/** Shows a trailing check mark and the current fill; pass `false` for the unchecked rows of the same group. */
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
		"flex min-h-9 items-center gap-2.5 max-sm:min-h-11 rounded-control px-2.5 py-1.5 text-left text-body transition-colors duration-150 hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:-outline-offset-2",
		checked && "bg-surface-active hover:bg-surface-active",
		tone === "danger" ? "text-danger-text" : "text-fg",
		disabled && "opacity-50",
	)}
>
	{#if leading}{@render leading()}{/if}
	<span class="min-w-0 flex-1">{@render children()}</span>
	{#if checked !== undefined}<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if checked}<Icon name="check" size={16} />{/if}</span>{/if}
</button>
