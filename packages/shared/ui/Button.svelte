<script lang="ts" module>
	export type ButtonVariant =
		| "primary"
		| "light"
		| "outline"
		| "ghost"
		| "soft"
		| "danger"
		| "danger-outline"
		| "ink"
		| "amber"
		| "on-done";
	export type ButtonSize = "xs" | "sm" | "md" | "lg";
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
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
	}

	let {
		variant = "primary",
		size = "md",
		href,
		external = false,
		type = "button",
		disabled = false,
		loading = false,
		full = false,
		title,
		class: klass = "",
		onclick,
		children,
	}: Props = $props();

	const VARIANTS: Record<ButtonVariant, string> = {
		primary: "bg-accent text-white font-semibold hover:brightness-110",
		light: "bg-fg text-on-light font-semibold hover:brightness-95",
		outline: "border border-line-strong text-fg hover:bg-white/4",
		ghost: "text-fg-3 hover:text-fg hover:bg-white/4",
		soft: "bg-hover-3 text-fg hover:brightness-115",
		danger: "bg-red-solid text-white font-semibold hover:brightness-110",
		"danger-outline": "border border-red-tint/40 text-red-text hover:bg-red-tint/10",
		ink: "bg-accent-strong text-white font-semibold hover:brightness-110",
		amber: "bg-amber-solid text-on-light font-semibold hover:brightness-105",
		"on-done": "border border-white/30 text-white hover:bg-white/10",
	};

	const SIZES: Record<ButtonSize, string> = {
		xs: "px-[9px] py-[4px] rounded-[6px] text-[11.5px]",
		sm: "px-[13px] py-[8px] rounded-[8px] text-[12.5px]",
		md: "px-[16px] py-[10px] rounded-[9px] text-[13.5px]",
		lg: "px-[20px] py-[13px] rounded-[10px] text-[14.5px]",
	};

	const classes = $derived(
		cx(
			"inline-flex items-center justify-center gap-[7px] whitespace-nowrap leading-none transition-[filter,background-color,color] duration-100 select-none",
			VARIANTS[variant],
			SIZES[size],
			full && "w-full",
			(disabled || loading) && "opacity-55 pointer-events-none",
			klass,
		),
	);
</script>

{#if href}
	<a {href} {title} class={classes} aria-disabled={disabled || undefined} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} {onclick}>
		{#if loading}<Spinner size={10} tone="current" />{/if}{@render children()}
	</a>
{:else}
	<button {type} {title} class={classes} disabled={disabled || loading} {onclick}>
		{#if loading}<Spinner size={10} tone="current" />{/if}{@render children()}
	</button>
{/if}
