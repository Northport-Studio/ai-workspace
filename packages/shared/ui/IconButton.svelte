<script lang="ts">
	import type { Snippet } from "svelte";
	import { SHOW_CLASS, type ControlState } from "./Button.svelte";
	import { cx } from "./cx.ts";
	import { platformKeys } from "./keys.ts";

	interface Props {
		/** Accessible name; also the tooltip. */
		label: string;
		/** Shown in the tooltip after the name ("⌘B"). */
		shortcut?: string;
		/** Pane's flat `.p-ib` is a row high (28px); 24 is `sm`, 20 `xs` (inline in a row). Any other size is set as is. */
		size?: number;
		active?: boolean;
		disabled?: boolean;
		/** `bare` is Pane's flat `.p-ib` (toolbars, heads, close buttons); `outline` a raised square `.p-btn.icon`; `danger` a flat one in the danger colour. */
		variant?: "outline" | "bare" | "danger";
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

	let { label, shortcut, size = 28, active = false, disabled = false, variant = "bare", toggle = false, haspopup, expanded, show, class: klass = "", onclick, children, ...rest }: Props = $props();

	const px = $derived(Math.max(20, size));
	/** Pane's own steps take its class; another size is drawn as asked. */
	const step = $derived(px <= 20 ? "xs" : px <= 24 ? "sm" : px <= 32 ? "" : null);
	const outline = $derived(variant === "outline");
	const on = $derived(active || !!expanded);
</script>

<button
	{...rest}
	type="button"
	aria-label={platformKeys(label)}
	aria-pressed={toggle ? active : undefined}
	aria-haspopup={haspopup}
	aria-expanded={haspopup ? !!expanded : undefined}
	aria-keyshortcuts={shortcut ? shortcut.replace("⌘", "Meta+").replace("⇧", "Shift+") : undefined}
	data-tip={platformKeys(shortcut ? `${label} (${shortcut})` : label)}
	data-show-state={show}
	{disabled}
	{onclick}
	style={step === null ? `width:${px}px;height:${px}px` : undefined}
	class={cx(
		outline ? cx("p-btn icon", step === "xs" || step === "sm" ? "sm" : "") : cx("p-ib", step),
		variant === "danger" && "danger",
		on && (outline ? "is-press" : "on"),
		show && SHOW_CLASS[show],
		klass,
	)}
>
	{@render children()}
</button>
