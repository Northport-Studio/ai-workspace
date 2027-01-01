<script lang="ts">
	/*
	 * Pane's phone sheet (`.p-sheet` over `.p-sheet-scrim`, F46): a panel that rises from the bottom edge, a grab bar,
	 * an optional head with its title, and the content. Below 640px every Menu and Popover is drawn in one (they pass
	 * their own role and keys through), and the phone shell's More sheet is one. Tapping the dimmed page or Escape
	 * closes it. Presentational: the caller decides when it is open by drawing it.
	 */
	import { onMount, type Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { portal } from "../anchor.ts";
	import { focusables } from "../dialog-stack.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> {
		/** The sheet's accessible name. */
		label: string;
		/** A head with this title (`.p-sheet-head`). */
		title?: string;
		/** A press on the dimmed page, or Escape. */
		onclose: () => void;
		/** Drawn in its parent's box, not at the end of the page: a frame in the design system, a phone mock. */
		inline?: boolean;
		/** Move focus into it on opening (off when the caller moves it itself). */
		autofocus?: boolean;
		/** The panel element, for a caller that moves focus among its rows (a menu). */
		el?: HTMLDivElement;
		foot?: Snippet;
		children: Snippet;
	}

	let { label, title, onclose, inline = false, autofocus = true, el = $bindable(), foot, children, class: klass, role = "dialog", onkeydown, ...rest }: Props = $props();

	onMount(() => {
		if (!autofocus) return;
		queueMicrotask(() => {
			if (el) (focusables(el)[0] ?? el).focus();
		});
	});

	function keydown(event: KeyboardEvent & { currentTarget: EventTarget & HTMLDivElement }) {
		onkeydown?.(event);
		if (event.defaultPrevented || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		onclose();
	}

	const attach = (node: HTMLElement) => (inline ? undefined : portal(node, true));
</script>

<div class={["host", { inline }]} use:attach>
	<button type="button" class="p-sheet-scrim is-open" tabindex="-1" aria-label="Close" onclick={onclose}></button>
	<div bind:this={el} {...rest} class={["p-sheet is-open", klass]} {role} aria-label={label} aria-modal={role === "dialog" ? "true" : undefined} tabindex="-1" onkeydown={keydown}>
		<div class="p-sheet-grab" aria-hidden="true"></div>
		{#if title}<div class="p-sheet-head"><span class="p-sheet-title">{title}</span></div>{/if}
		<div class="body">{@render children()}</div>
		{#if foot}<div class="foot">{@render foot()}</div>{/if}
	</div>
</div>

<style>
	.host {
		position: fixed;
		inset: 0;
		z-index: 80;
	}
	.host.inline {
		position: absolute;
	}
	.p-sheet-scrim {
		width: 100%;
		border: 0;
		padding: 0;
	}
	.p-sheet {
		display: flex;
		flex-direction: column;
		max-height: 85%;
		padding-bottom: calc(var(--s4) + env(safe-area-inset-bottom, 0px));
		outline: none;
	}
	.body {
		min-height: 0;
		overflow: auto;
	}
	.foot {
		flex: none;
		padding-top: var(--s2);
	}
</style>
