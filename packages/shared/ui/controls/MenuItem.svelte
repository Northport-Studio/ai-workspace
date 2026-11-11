<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ControlState } from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		onselect: () => void;
		tone?: "default" | "danger";
		/** Shows a trailing check mark and the current fill; pass `false` for the unchecked rows of the same group. */
		checked?: boolean;
		disabled?: boolean;
		/** Avatar, icon or colour tile before the label. */
		leading?: Snippet;
		/** An icon before the label, when there is no `leading`. */
		icon?: IconName;
		/** Muted text at the end of the row: what the choice does ("Answers only"), its kind, or its shortcut. */
		hint?: string;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		children: Snippet;
	}

	let { onselect, tone = "default", checked, disabled = false, leading, icon, hint, show, children }: Props = $props();
</script>

<!-- A filled tile, never a bordered box: hover and keyboard focus fill it, a press fills it a step further. 32px; 40px on a phone. -->
<button
	type="button"
	role={checked === undefined ? "menuitem" : "menuitemradio"}
	aria-checked={checked}
	{disabled}
	data-show-state={show}
	onclick={() => onselect()}
	class={cx(
		"flex min-h-8 items-center gap-2 rounded-control px-2 py-1.5 text-left text-small transition-colors max-sm:min-h-10 focus-visible:-outline-offset-2",
		checked ? "bg-surface-active" : "hovered:bg-surface-hover focus-visible:bg-surface-hover pressed:bg-surface-active",
		tone === "danger" ? "text-danger-text" : "text-fg",
		disabled && "opacity-50",
	)}
>
	{#if leading}{@render leading()}{:else if icon}<Icon name={icon} size={16} class="flex-none" />{/if}
	<span class="min-w-0 flex-1">{@render children()}</span>
	{#if hint}<span class="flex-none text-small text-fg-muted">{hint}</span>{/if}
	{#if checked !== undefined}<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if checked}<Icon name="check" size={16} />{/if}</span>{/if}
</button>
