<script lang="ts">
	import { sliderFill, sliderKey } from "./keys.ts";

	interface Props {
		value: number;
		min?: number;
		max?: number;
		step?: number;
		label: string;
		/** The value as shown in the head (`40%`, `1.5×`); the number itself when left out. */
		format?: (value: number) => string;
		/** Labels spread under the track (its ends and marks between). */
		ticks?: (string | number)[];
		disabled?: boolean;
		/** Every move, while dragging or on a key. */
		onchange: (value: number) => void;
		/** Once the value settles: the pointer let go, or a key. */
		oncommit?: (value: number) => void;
	}

	let { value, min = 0, max = 100, step = 1, label, format, ticks, disabled = false, onchange, oncommit }: Props = $props();

	const uid = $props.id();
	const shown = $derived(format ? format(value) : String(value));

	// Shift+arrows and PageUp/PageDown move ten steps (the native range moves one): every key goes through `sliderKey`.
	function keydown(event: KeyboardEvent) {
		const next = sliderKey(event.key, event.shiftKey, value, { min, max, step });
		if (next === null) return;
		event.preventDefault();
		if (next === value) return;
		onchange(next);
		oncommit?.(next);
	}
</script>

<div class="p-slider">
	<div class="p-slider-head">
		<label for="{uid}-range">{label}</label>
		<output for="{uid}-range">{shown}</output>
	</div>
	<input
		id="{uid}-range"
		class="p-range"
		type="range"
		{min}
		{max}
		{step}
		{value}
		{disabled}
		aria-valuetext={format ? shown : undefined}
		style:--v={sliderFill(value, min, max)}
		oninput={(e) => onchange(Number(e.currentTarget.value))}
		onchange={(e) => oncommit?.(Number(e.currentTarget.value))}
		onkeydown={keydown}
	/>
	{#if ticks?.length}
		<div class="p-slider-ticks" aria-hidden="true">
			{#each ticks as tick, i (i)}<span>{tick}</span>{/each}
		</div>
	{/if}
</div>

<style>
	.p-range:focus-visible {
		outline: none;
	}
	/* Firefox: the same track and thumb as Pane's WebKit rules. */
	.p-range::-moz-range-track {
		height: 4px;
		border-radius: var(--r-1);
		/* tokens-allow: the track's fill to `--v`, a hard stop (no blend), the same as Pane's WebKit rule */
		background: linear-gradient(90deg, var(--accent) var(--v), var(--track) var(--v));
	}
	.p-range::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: 0;
		border-radius: var(--r-2);
		background: var(--white);
		box-shadow:
			0 0 0 1px var(--line-strong),
			var(--shadow-1);
	}
</style>
