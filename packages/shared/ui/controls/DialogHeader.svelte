<script lang="ts">
	interface Props {
		title: string;
		description?: string;
	}

	let { title, description }: Props = $props();
</script>

<div class="flex flex-none flex-col gap-[4px] px-[20px] pb-[6px] pt-[18px]">
	<h2 class="m-0 text-[17px] font-semibold">{title}</h2>
	{#if description}<p class="m-0 text-[12.5px] text-fg-4">{description}</p>{/if}
</div>
