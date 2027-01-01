<script lang="ts" module>
	/**
	 * Pane's `.p-btn` (packages/pane/web/css/components/actions.css). `primary` is the one accent-filled action of a
	 * view: never more than one per view. `secondary` is Pane's default raised button, `ghost` has no edge, `danger`
	 * is the filled danger button that confirms a destructive action, `danger-ghost` the quiet one in a row, and
	 * `link` an inline text action in the accent text colour.
	 */
	export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-ghost" | "link";
	/** Pane's rows: `sm` 24px dense rows and toolbars, `md` 28px (the default), `lg` 32px page actions, `xl` 40px a phone's thumb bars and the public pages. `xs` is the old inline size, now `sm`. */
	export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl";
	/** A state drawn still, for the design system's state sheets. */
	export type ControlState = "hover" | "pressed" | "focus";

	/** Pane's class for a drawn state: `.is-hover`, `.is-press`, `.is-focus`. */
	export const SHOW_CLASS: Record<ControlState, string> = { hover: "is-hover", pressed: "is-press", focus: "is-focus" };

	/** The `.p-btn` classes for a variant and size (also used by SplitButton and links drawn as buttons). */
	export function buttonClass(variant: ButtonVariant, size: ButtonSize): string[] {
		const sz = size === "xs" ? "sm" : size === "md" ? "" : size;
		return ["p-btn", variant === "secondary" || variant === "link" ? "" : variant, variant === "link" ? "p-btn-link" : "", sz].filter(Boolean);
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";
	import type { IconName } from "./icons.ts";

	interface Props {
		variant?: ButtonVariant;
		size?: ButtonSize;
		/** An icon before the text. */
		icon?: IconName;
		href?: string;
		/** With `href`: open in a new tab (adds `rel="noopener noreferrer"`). */
		external?: boolean;
		type?: "button" | "submit";
		disabled?: boolean;
		/** Pane's `.is-loading`: the label stays for its width, a spinner draws over it. */
		loading?: boolean;
		/** Stretch to the container width. */
		full?: boolean;
		title?: string;
		/** When the visible text is not the whole name (a count, a shortcut). */
		label?: string;
		/** It opens a menu, listbox or dialog: `aria-haspopup`. */
		haspopup?: "menu" | "listbox" | "dialog" | true;
		/** With `haspopup`: whether what it opens is open (`aria-expanded`). */
		expanded?: boolean;
		/** A toggle (a filter chip): `aria-pressed`, drawn pressed in when true. */
		pressed?: boolean;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
		[attr: `data-${string}`]: unknown;
	}

	let {
		variant = "secondary",
		size = "md",
		icon,
		href,
		external = false,
		type = "button",
		disabled = false,
		loading = false,
		full = false,
		title,
		label,
		haspopup,
		expanded,
		pressed,
		show,
		class: klass = "",
		onclick,
		children,
		...rest
	}: Props = $props();

	const off = $derived(disabled && !loading);
	const classes = $derived(cx(...buttonClass(variant, size), full && "block", loading && "is-loading", pressed && "is-press", show && SHOW_CLASS[show], klass));
</script>

{#snippet body()}
	{#if icon}<Icon name={icon} class="p-i" />{/if}{@render children()}
{/snippet}

{#if href}
	<a
		{...rest}
		{href}
		{title}
		aria-label={label}
		class={cx(classes, off && "is-disabled")}
		aria-disabled={off || undefined}
		aria-haspopup={haspopup}
		aria-expanded={haspopup ? !!expanded : undefined}
		target={external ? "_blank" : undefined}
		rel={external ? "noopener noreferrer" : undefined}
		data-show-state={show}
		{onclick}
	>
		{@render body()}
	</a>
{:else}
	<button
		{...rest}
		{type}
		{title}
		aria-label={label}
		class={classes}
		disabled={disabled || loading}
		aria-busy={loading || undefined}
		aria-haspopup={haspopup}
		aria-expanded={haspopup ? !!expanded : undefined}
		aria-pressed={pressed}
		data-show-state={show}
		{onclick}
	>
		{@render body()}
	</button>
{/if}

<style>
	/* `link`: Pane's `.p-link` text on a button's box, with no raised edge. */
	:global(.p-btn.p-btn-link) {
		--_sh: 0 0 0 0 transparent;
		background: transparent;
		color: var(--accent-text);
		padding: 0 var(--s1);
	}
	:global(.p-btn.p-btn-link:hover) {
		text-decoration: underline;
		background: transparent;
	}
	/* `full`: Pane's `.p-btn.block`. Pane loads in the `base` layer, so Tailwind's `.block` utility (display: block)
	   would win and drop the icon above the text; this rule is unlayered and keeps the button a flex row. */
	.p-btn.block {
		display: flex;
	}
</style>
