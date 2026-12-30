<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ControlState } from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		onselect: () => void;
		tone?: "default" | "danger";
		/** Marks the row chosen in its group (`menuitemradio`, a dot in the check slot); pass `false` for the unchecked rows of the same group. */
		checked?: boolean;
		/** With `checked`: an on/off choice of its own (`menuitemcheckbox`, a check mark) instead of one of a group. */
		toggle?: boolean;
		disabled?: boolean;
		/** Avatar, icon or colour tile before the label. */
		leading?: Snippet;
		/** An icon before the label, when there is no `leading`. */
		icon?: IconName;
		/** Muted text at the end of the row: what the choice does ("Answers only"), its kind. */
		hint?: string;
		/** A shortcut at the end of the row, in the shortcut face ("⌘D"). */
		shortcut?: string;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		children: Snippet;
	}

	let { onselect, tone = "default", checked, toggle = false, disabled = false, leading, icon, hint, shortcut, show, children }: Props = $props();

	const role = $derived(checked === undefined ? "menuitem" : toggle ? "menuitemcheckbox" : "menuitemradio");
</script>

<!-- Pane's menu row (.p-mi): the solid selection colour on hover and keyboard focus. 26px, 40px on a phone; a row of two lines grows. -->
<button
	type="button"
	{role}
	aria-checked={checked}
	aria-disabled={disabled || undefined}
	{disabled}
	data-show-state={show}
	onclick={() => onselect()}
	class={["p-mi h-auto min-h-[26px] w-full py-1 text-left max-sm:min-h-10", tone === "danger" && "danger", show === "hover" && "is-hover", (show === "pressed" || show === "focus") && "is-active"]}
>
	{#if checked !== undefined}<span class="p-mcheck" aria-hidden="true">{#if toggle}<Icon name="check" class="p-i" />{/if}</span>{/if}
	{#if leading}{@render leading()}{:else if icon}<Icon name={icon} class="p-i" />{/if}
	<span class="min-w-0 flex-1 truncate">{@render children()}</span>
	{#if shortcut}<span class="p-shortcut">{shortcut}</span>{:else if hint}<span class="p-mi-meta">{hint}</span>{/if}
</button>
