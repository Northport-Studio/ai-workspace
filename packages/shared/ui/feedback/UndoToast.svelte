<script lang="ts">
	/*
	 * Pane's UndoToast (F49): what was just done, Undo beside it and the timer line running out under it. Hover or
	 * focus pauses the timer (CSS). When the line has run out, `onExpire`. Mod+Z undoes while it shows: the Undo
	 * system's key, not this toast's. Esc dismisses.
	 */
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class"> {
		message: string;
		/** The button's words. */
		action?: string;
		/** The keys shown beside it ("⌘Z"). */
		keys?: string;
		/** How long it shows, in ms. */
		duration?: number;
		/** It is leaving (Pane's `.is-leaving`). */
		leaving?: boolean;
		onUndo: () => void;
		onExpire?: () => void;
		class?: string;
	}

	let { message, action = "Undo", keys, duration = 6000, leaving = false, onUndo, onExpire, class: klass = "", ...rest }: Props = $props();

	function keydown(event: KeyboardEvent) {
		if (event.key !== "Escape" || !onExpire) return;
		event.stopPropagation();
		onExpire();
	}
</script>

<div {...rest} class={cx("p-toast", "undo-toast", leaving && "is-leaving", klass)} role="status" onkeydown={keydown}>
	<Icon name="undo-2" class="p-i" />
	<span class="p-toast-text">{message}</span>
	{#if keys}<span class="p-shortcut" aria-hidden="true">{keys}</span>{/if}
	<button type="button" class="p-toast-action" onclick={onUndo}>{action}</button>
	<span class="p-toast-timer" style="animation-duration:{duration}ms" onanimationend={() => onExpire?.()}></span>
</div>

<style>
	.undo-toast {
		position: relative;
		overflow: hidden;
	}
	.undo-toast .p-toast-timer {
		width: 100%;
		animation-name: undo-timer;
		animation-timing-function: linear;
		animation-fill-mode: forwards;
	}
	.undo-toast:hover .p-toast-timer,
	.undo-toast:focus-within .p-toast-timer {
		animation-play-state: paused;
	}
	@keyframes undo-timer {
		to {
			width: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.undo-toast .p-toast-timer {
			animation-timing-function: steps(1, end);
		}
	}
</style>
