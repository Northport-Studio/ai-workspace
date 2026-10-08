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
		"flex flex-col gap-[5px] rounded-panel border-[1.5px] p-[14px] text-left text-fg transition-colors duration-100",
		selected ? "border-accent bg-accent-subtle" : "border-line bg-bg",
		disabled && "opacity-50",
	)}
>
	<span class="text-small font-semibold">{title}</span>
	{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
</button>
