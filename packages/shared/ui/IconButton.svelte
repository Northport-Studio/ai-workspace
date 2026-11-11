<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ControlState } from "./Button.svelte";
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
		/** It opens a menu, listbox or dialog: `aria-haspopup`. */
		haspopup?: "menu" | "listbox" | "dialog" | true;
		/** With `haspopup`: whether what it opens is open (`aria-expanded`); drawn as `active`. */
		expanded?: boolean;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
		[attr: `data-${string}`]: unknown;
	}

	let { label, shortcut, size = 32, active = false, disabled = false, variant = "bare", toggle = false, haspopup, expanded, show, class: klass = "", onclick, children, ...rest }: Props = $props();
	const px = $derived(Math.max(24, size));
	const on = $derived(active || !!expanded);
</script>

<button
	{...rest}
	type="button"
	aria-label={label}
	aria-pressed={toggle ? active : undefined}
	aria-haspopup={haspopup}
	aria-expanded={haspopup ? !!expanded : undefined}
	aria-keyshortcuts={shortcut ? shortcut.replace("⌘", "Meta+").replace("⇧", "Shift+") : undefined}
	data-tip={shortcut ? `${label} (${shortcut})` : label}
	data-show-state={show}
	{disabled}
	{onclick}
	style="width:{px}px;height:{px}px"
	class={cx(
		"inline-grid flex-none place-items-center rounded-control border transition-colors",
		variant === "outline" ? "border-line-strong pressed:border-gray-9" : "border-transparent",
		on ? "bg-surface-active text-fg" : cx(variant === "outline" && "bg-surface", "text-fg-muted hovered:bg-surface-hover hovered:text-fg pressed:bg-surface-active pressed:text-fg"),
		disabled && "opacity-50",
		klass,
	)}
>
	{@render children()}
</button>
