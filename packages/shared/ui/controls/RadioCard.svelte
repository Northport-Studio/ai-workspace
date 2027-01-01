<script lang="ts">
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
		checked: boolean;
		disabled?: boolean;
		onselect: () => void;
	}

	let { name, value, label, description, icon, sample, sampleClass, checked, disabled = false, onselect }: Props = $props();
</script>

<!-- One choice of a few, each explained: Pane's `.p-optcard`, a native radio in a card. Put the cards of a group in a
     `fieldset` with a `legend` (or Pane's `.p-radiocards` grid). -->
<label class="p-optcard">
	<input type="radio" {name} {value} {checked} {disabled} onchange={() => onselect()} />
	<span class="p-dot"></span>
	{#if icon}<Icon name={icon} size="md" class="p-i card-icon" />{/if}
	<span class="p-optcard-text">
		<span>{label}</span>
		{#if description}<span class="desc">{description}</span>{/if}
		{#if sample}<span class={["sample", sampleClass]} data-radio-sample>{sample}</span>{/if}
	</span>
</label>

<style>
	.p-optcard > input:focus-visible {
		outline: none;
	}
	.card-icon {
		flex: none;
		margin-top: 1px;
		color: var(--text-2);
	}
	.desc {
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	/* `.p-optcard-text > :last-child` is the muted description; a sample shown under it is in the text's own size and colour. */
	.p-optcard-text > .sample {
		padding-top: 4px;
		font-size: var(--text-md);
		color: var(--text);
	}
</style>
