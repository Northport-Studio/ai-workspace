<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One button of a group: a choice (Day, Week, Month) or a step (‹ Today ›). */
	export interface ButtonGroupItem {
		value: string;
		/** Its text; with `iconOnly`, its name (the tooltip and `aria-label`). */
		label: string;
		icon?: IconName;
		/** Draw the icon alone (‹ and › beside Today). */
		iconOnly?: boolean;
		/** A shortcut shown in its tooltip (`data-tip-kbd`). */
		keys?: string;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import type { ButtonSize } from "../Button.svelte";
	import { buttonClass } from "../Button.svelte";
	import Icon from "../Icon.svelte";

	/*
	 * Pane's button group (`.p-btngroup`): raised buttons joined edge to edge. With `value` it is one choice of
	 * several (Day / Week / Month: the chosen one pressed in, `aria-pressed`); without, each button is its own action
	 * (‹ Today ›) and `onpress` says which. A segmented control (`Segmented`) is the quieter switch inside a toolbar;
	 * this one stands beside other buttons.
	 */
	interface Props {
		items: ButtonGroupItem[];
		/** The chosen item: the group is exclusive. Unset: every button is an action. */
		value?: string;
		/** A button was pressed (its `value`). */
		onpress: (value: string) => void;
		size?: ButtonSize;
		/** The group's name for screen readers ("Calendar range"). */
		label: string;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { items, value, onpress, size = "md", label, class: klass = "", ...rest }: Props = $props();

	const exclusive = $derived(value !== undefined);
</script>

<div {...rest} class={["p-btngroup", klass]} role="group" aria-label={label}>
	{#each items as item (item.value)}
		<button
			type="button"
			class={[...buttonClass("secondary", size), item.iconOnly && "icon"]}
			aria-pressed={exclusive ? item.value === value : undefined}
			aria-label={item.iconOnly ? item.label : undefined}
			data-tip={item.iconOnly || item.keys ? item.label : undefined}
			data-tip-kbd={item.keys}
			disabled={item.disabled}
			onclick={() => onpress(item.value)}
		>
			{#if item.icon}<Icon name={item.icon} class="p-i" />{/if}
			{#if !item.iconOnly}{item.label}{/if}
		</button>
	{/each}
</div>
