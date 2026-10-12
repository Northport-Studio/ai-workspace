<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		title: string;
		/** Before the title. */
		icon?: IconName;
		description?: string;
		selected: boolean;
		disabled?: boolean;
		onselect: () => void;
	}

	let { title, icon, description, selected, disabled = false, onselect }: Props = $props();
</script>

<button
	type="button"
	role="radio"
	aria-checked={selected}
	{disabled}
	onclick={() => onselect()}
	class={cx(
		"flex flex-col gap-1 rounded-panel border p-3.5 text-left text-fg transition-colors duration-150",
		selected ? "border-accent-text bg-accent-subtle" : "border-line-strong bg-surface hover:bg-surface-hover",
		disabled && "opacity-50",
	)}
>
	<span class="flex items-center gap-2 text-body font-medium">{#if icon}<Icon name={icon} size={16} class={selected ? "flex-none text-accent-text" : "flex-none text-fg-muted"} />{/if}{title}</span>
	{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
</button>
