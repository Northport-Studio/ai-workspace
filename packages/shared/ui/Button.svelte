<script lang="ts" module>
	/**
	 * `primary` is the one accent-filled action of a view: never more than one per view. `secondary` is bordered,
	 * `ghost` has no border and keeps that shape when hovered or pressed, `danger` is a bordered button in the danger
	 * colour for actions that destroy something.
	 */
	export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
	/** `xs` 24px inline in a row, `sm` 32px bars, lists and toolbars, `md` 36px page actions and the composer row, `lg` 44px a phone's thumb bars and the public pages. */
	export type ButtonSize = "xs" | "sm" | "md" | "lg";
	/** A state drawn still, for the design system's state sheets. */
	export type ControlState = "hover" | "pressed" | "focus";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";
	import Spinner from "./Spinner.svelte";

	interface Props {
		variant?: ButtonVariant;
		size?: ButtonSize;
		href?: string;
		/** With `href`: open in a new tab (adds `rel="noopener noreferrer"`). */
		external?: boolean;
		type?: "button" | "submit";
		disabled?: boolean;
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
		/** A toggle (a filter chip): `aria-pressed`, drawn chosen when true. */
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

	/*
	 * Hover and press change colour only. Pressed is a fill step with a stronger edge; a pressed primary keeps to the
	 * lichen palette with a dark edge (no inner shadow: shadows are for overlays). A ghost keeps its borderless shape.
	 */
	const VARIANTS: Record<ButtonVariant, string> = {
		primary: "border-accent bg-accent font-semibold text-accent-contrast hovered:border-accent-hover hovered:bg-accent-hover pressed:border-accent-contrast pressed:bg-accent-pressed",
		secondary: "border-line-strong bg-surface font-medium text-fg hovered:bg-surface-hover pressed:border-gray-9 pressed:bg-surface-active",
		ghost: "border-transparent font-medium text-fg hovered:bg-surface-hover pressed:bg-surface-active",
		danger: "border-line-strong bg-surface font-medium text-danger-text hovered:bg-danger-bg pressed:border-danger pressed:bg-danger-bg",
	};
	/** A chosen toggle (`pressed`): a stronger edge and bold text, like a filter chip that is on. */
	const CHOSEN = "border-gray-9 bg-surface font-semibold text-fg hovered:bg-surface-hover pressed:bg-surface-active";

	const SIZES: Record<ButtonSize, string> = {
		xs: "h-6 px-2 text-small",
		sm: "h-8 px-3 text-small",
		md: "h-9 px-3 text-small",
		lg: "h-11 px-[18px] text-body",
	};

	/*
	 * Disabled keeps the button's own shape and colour at half strength, as Checkbox does; a disabled main button also
	 * loses its colour (a flat neutral fill) so it never reads as a live lichen one. Loading keeps the full colour.
	 */
	const off = $derived(disabled && !loading);
	const classes = $derived(
		cx(
			"inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control border no-underline transition-colors select-none",
			off && variant === "primary" ? "border-transparent bg-surface-active font-semibold text-fg-muted" : pressed && variant === "secondary" ? CHOSEN : VARIANTS[variant],
			SIZES[size],
			full && "w-full",
			off && variant !== "primary" && "opacity-50",
			loading && "pointer-events-none",
			klass,
		),
	);
</script>

{#if href}
	<a
		{...rest}
		{href}
		{title}
		aria-label={label}
		class={cx(classes, off && "pointer-events-none")}
		aria-disabled={off || undefined}
		aria-haspopup={haspopup}
		aria-expanded={haspopup ? !!expanded : undefined}
		target={external ? "_blank" : undefined}
		rel={external ? "noopener noreferrer" : undefined}
		data-show-state={show}
		{onclick}
	>
		{#if loading}<Spinner size={14} tone="current" />{/if}{@render children()}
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
		{#if loading}<Spinner size={14} tone="current" />{/if}{@render children()}
	</button>
{/if}
