<script lang="ts" module>
	/**
	 * `primary` is the one accent-filled action of a view: never more than one per view. `secondary` is bordered,
	 * `ghost` has no border until hovered, `danger` is for actions that destroy something.
	 */
	export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
	/** `lg` 44px (every primary action is), `md` 36px, `sm` 32px for toolbars and dense rows. */
	export type ButtonSize = "sm" | "md" | "lg";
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
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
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
		class: klass = "",
		onclick,
		children,
	}: Props = $props();

	const VARIANTS: Record<ButtonVariant, string> = {
		primary: "border border-accent bg-accent text-accent-contrast hover:border-accent-hover hover:bg-accent-hover",
		secondary: "border border-line-strong bg-surface text-fg hover:bg-surface-hover",
		ghost: "border border-transparent text-fg hover:bg-surface-hover",
		danger: "border border-danger bg-danger text-accent-contrast hover:opacity-90",
	};

	const SIZES: Record<ButtonSize, string> = {
		sm: "h-8 px-3 text-small",
		md: "h-9 px-3.5 text-body",
		lg: "h-11 px-[18px] text-body",
	};

	const classes = $derived(
		cx(
			"inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium no-underline transition-colors duration-150 select-none",
			VARIANTS[variant],
			// A primary action is always 44px tall, whatever row it sits in.
			variant === "primary" ? SIZES.lg : SIZES[size],
			full && "w-full",
			(disabled || loading) && "opacity-60 pointer-events-none",
			klass,
		),
	);
</script>

{#if href}
	<a {href} {title} aria-label={label} class={classes} aria-disabled={disabled || undefined} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} {onclick}>
		{#if loading}<Spinner size={14} tone="current" />{/if}{@render children()}
	</a>
{:else}
	<button {type} {title} aria-label={label} class={classes} disabled={disabled || loading} aria-busy={loading || undefined} {onclick}>
		{#if loading}<Spinner size={14} tone="current" />{/if}{@render children()}
	</button>
{/if}
