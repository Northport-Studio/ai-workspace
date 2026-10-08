<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		description?: string;
		selected: boolean;
		disabled?: boolean;
		onselect: () => void;
	}

	let { title, description, selected, disabled = false, onselect }: Props = $props();
</script>

<button
	type="button"
	role="radio"
	aria-checked={selected}
	{disabled}
	onclick={() => onselect()}
	class={cx(
		"flex flex-col gap-1 rounded-panel border p-3.5 text-left text-fg transition-colors duration-150",
		selected ? "border-accent bg-accent-subtle" : "border-line-strong bg-surface hover:bg-surface-hover",
		disabled && "opacity-50",
	)}
>
	<span class="text-body font-medium">{title}</span>
	{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
</button>
