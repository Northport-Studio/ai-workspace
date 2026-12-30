<script lang="ts">
	/*
	 * The pins on a photo (A40, §2.5): Pane's numbered `.p-pin`s over the picture, one per point that has comments,
	 * and the pin being put down (its composer is open in the side). While `pinning`, a click on the photo calls
	 * `onplace` with where it was, in the layer's own pixels. Stateless.
	 */
	import type { CommentAnchor } from "@yard/shared/contract";
	import type { Pin } from "./lightbox.svelte.ts";

	interface Props {
		pins: Pin[];
		/** The pin waiting for its first comment. */
		pending?: CommentAnchor | null;
		pendingNumber?: number;
		focused?: string | null;
		pinning?: boolean;
		onplace?: (x: number, y: number, width: number, height: number) => void;
		onpin?: (pin: Pin) => void;
	}

	let { pins, pending = null, pendingNumber = pins.length + 1, focused = null, pinning = false, onplace, onpin }: Props = $props();

	const at = (x: number, y: number) => `left: calc(${(x * 100).toFixed(2)}% - 11px); top: calc(${(y * 100).toFixed(2)}% - 22px)`;

	function place(e: MouseEvent) {
		if (!pinning || e.target !== e.currentTarget) return;
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		onplace?.(e.clientX - box.left, e.clientY - box.top, box.width, box.height);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="layer" class:pinning onclick={place} data-pin-layer data-pinning={pinning || undefined} title={pinning ? "Click to pin a comment here" : undefined}>
	{#each pins as pin (pin.key)}
		<button
			type="button"
			class="p-pin"
			class:quiet={pin.resolved}
			class:current={pin.group.threads.some((t) => t.id === focused)}
			style={at(pin.x, pin.y)}
			aria-label={`Pin ${pin.n}: ${pin.open === 1 ? "1 open comment" : `${pin.open} open comments`}`}
			data-pin={pin.n}
			onclick={() => onpin?.(pin)}>{pin.n}</button
		>
	{/each}
	{#if pending && pending.kind === "region"}
		<span class="p-pin new" style={at(pending.x, pending.y)} data-pin-pending>{pendingNumber}</span>
	{/if}
</div>

<style>
	.layer {
		position: absolute;
		inset: 0;
	}
	.layer.pinning {
		cursor: crosshair;
	}
	.p-pin {
		z-index: 1;
	}
	.p-pin.quiet {
		background: var(--text-3);
	}
	.p-pin.current {
		box-shadow: 0 0 0 2px var(--white), 0 0 0 4px var(--accent);
	}
	.p-pin.new {
		pointer-events: none;
		opacity: 0.85;
	}
</style>
