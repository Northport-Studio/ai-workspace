<script lang="ts">
	import Toggle from "../Toggle.svelte";

	interface Props {
		title: string;
		description?: string;
		checked: boolean;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	}

	let { title, description, checked, disabled = false, onchange }: Props = $props();
</script>

<div class="flex items-center gap-[12px] rounded-[9px] bg-input px-[12px] py-[10px]">
	<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
		<span class="text-[13px] text-fg">{title}</span>
		{#if description}<span class="text-[11.5px] text-fg-5">{description}</span>{/if}
	</div>
	<Toggle {checked} label={title} {disabled} {onchange} />
</div>
