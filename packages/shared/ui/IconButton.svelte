<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";

	interface Props {
		/** Accessible name; also the tooltip. */
		label: string;
		/** Shown in the tooltip after the name ("⌘B"). */
		shortcut?: string;
		/** 32px by default (dense toolbars); 24px is the floor, for a button inline in a row. */
		size?: number;
		active?: boolean;
		disabled?: boolean;
		/** `bare` drops the border (close buttons inside panels). */
		variant?: "outline" | "bare";
		/** Marks a toggle: `aria-pressed` follows `active`. */
		toggle?: boolean;
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
	}

	let { label, shortcut, size = 32, active = false, disabled = false, variant = "bare", toggle = false, class: klass = "", onclick, children }: Props = $props();
	const px = $derived(Math.max(24, size));
</script>

<button
	type="button"
	aria-label={label}
	aria-pressed={toggle ? active : undefined}
	aria-keyshortcuts={shortcut ? shortcut.replace("⌘", "Meta+").replace("⇧", "Shift+") : undefined}
	data-tip={shortcut ? `${label} (${shortcut})` : label}
	{disabled}
	{onclick}
	style="width:{px}px;height:{px}px"
	class={cx(
		"inline-grid flex-none place-items-center rounded-control transition-colors duration-150",
		variant === "outline" ? "border border-line-strong bg-surface" : "border border-transparent",
		active ? "bg-surface-active text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg",
		disabled && "opacity-50",
		klass,
	)}
>
	{@render children()}
</button>
