<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** The radio group this card is one choice of: the same on every card of a group. */
		name: string;
		value: string;
		label: string;
		/** One plain sentence under the label: what choosing this means. */
		description?: string;
		/** Between the radio and the label. */
		icon?: IconName;
		/** A line shown in the choice itself, under the description (a font, set by `sampleClass`). */
		sample?: string;
		sampleClass?: string;
		/** Colours shown as small squares before the label (a theme's ground, surface and accent). */
		swatch?: readonly string[];
		checked: boolean;
		disabled?: boolean;
		onselect: () => void;
	}

	let { name, value, label, description, icon, sample, sampleClass, swatch, checked, disabled = false, onselect }: Props = $props();
</script>

<!-- One choice of a few, each explained: a native radio in a full-width card. Put the cards of a group in a `fieldset` with a `legend`. -->
<label
	class={cx(
		"flex min-h-14 items-center gap-3 rounded-control border px-4 py-3 transition-colors duration-150",
		checked ? "border-accent-text bg-accent-subtle" : "border-line bg-surface",
		disabled ? "opacity-50" : "cursor-pointer",
		!checked && !disabled && "hover:bg-surface-hover",
	)}
>
	<input type="radio" {name} {value} {checked} {disabled} onchange={() => onselect()} class="size-4 flex-none accent-[var(--accent-text)]" />
	{#if icon}<Icon name={icon} size={20} class="flex-none text-fg-muted" />{/if}
	{#if swatch?.length}
		<span class="flex flex-none overflow-hidden rounded-control border border-line-strong" aria-hidden="true" data-radio-swatch>
			{#each swatch as colour, i (i)}<span class="size-5" style:background={colour}></span>{/each}
		</span>
	{/if}
	<span class="flex min-w-0 flex-col">
		<span class="font-medium text-fg">{label}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
		{#if sample}<span class={cx("pt-1 text-body text-fg", sampleClass)} data-radio-sample>{sample}</span>{/if}
	</span>
</label>
