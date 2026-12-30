<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "./cx.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "children"> {
		/** Pane's `.p-toolbar`: a row of tool buttons. `sm` is the 24px row. */
		size?: "sm" | "md";
		/** No background or border: a toolbar inside a bar that has its own. */
		plain?: boolean;
		/** The toolbar's name ("Formatting"). */
		label?: string;
		class?: string;
		children: Snippet;
	}

	let { size = "md", plain = false, label, class: klass = "", children, ...rest }: Props = $props();

	/** Arrow keys, Home and End move between the buttons (one tab stop is the page's choice, not forced here). */
	function onkeydown(event: KeyboardEvent) {
		const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
		if (!keys.includes(event.key)) return;
		const bar = event.currentTarget as HTMLElement;
		const items = [...bar.querySelectorAll<HTMLElement>("button:not([disabled]), [href]")];
		const at = items.indexOf(document.activeElement as HTMLElement);
		if (at < 0 || items.length === 0) return;
		event.preventDefault();
		const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (at + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
		items[next]?.focus();
	}
</script>

<div {...rest} class={cx("p-toolbar", size === "sm" && "sm", plain && "plain", klass)} role="toolbar" aria-label={label} tabindex={-1} {onkeydown}>
	{@render children()}
</div>

<style>
	/* Pane takes the body's 13px for granted; Yard's body is 16px. */
	.p-toolbar {
		font-size: var(--text-md);
	}
</style>
