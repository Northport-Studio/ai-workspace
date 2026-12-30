<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLButtonAttributes } from "svelte/elements";
	import { SHOW_CLASS, type ControlState } from "./Button.svelte";
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";
	import type { IconName } from "./icons.ts";

	interface Props extends Omit<HTMLButtonAttributes, "class" | "children"> {
		/** Pane's `.p-tbtn` (icon and text) or `.p-ib` (`iconOnly`). */
		icon?: IconName;
		/** The visible text, or the name when `iconOnly`. */
		label?: string;
		iconOnly?: boolean;
		/** A toggle (Bold, Show grid): `aria-pressed`. */
		pressed?: boolean;
		/** It opens a menu: `aria-expanded`. */
		expanded?: boolean;
		danger?: boolean;
		/** The design system's state sheets. */
		show?: ControlState;
		class?: string;
		children?: Snippet;
	}

	let { icon, label, iconOnly = false, pressed, expanded, danger = false, show, class: klass = "", children, type = "button", ...rest }: Props = $props();
</script>

<button
	{type}
	{...rest}
	class={cx(iconOnly ? "p-ib" : "p-tbtn", danger && "danger", show && SHOW_CLASS[show], klass)}
	aria-label={iconOnly ? label : undefined}
	title={iconOnly ? (rest.title ?? label) : rest.title}
	aria-pressed={pressed}
	aria-expanded={expanded}
>
	{#if icon}<Icon name={icon} class="p-i" />{/if}
	{#if !iconOnly}{#if children}{@render children()}{:else}{label}{/if}{/if}
</button>

<style>
	/* Pane takes the body's 13px for granted; a toolbar inside a larger text block keeps its own size. */
	button {
		font-size: var(--text-md);
	}
</style>
