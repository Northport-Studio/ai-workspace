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
		"flex flex-col gap-[5px] rounded-[11px] border-[1.5px] p-[14px] text-left text-fg transition-colors duration-100",
		selected ? "border-accent bg-accent/8" : "border-line-soft bg-input",
		disabled && "opacity-50",
	)}
>
	<span class="text-[14px] font-semibold">{title}</span>
	{#if description}<span class="text-[12px] leading-[1.4] text-fg-4">{description}</span>{/if}
</button>
