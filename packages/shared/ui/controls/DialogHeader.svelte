<script lang="ts">
	interface Props {
		title: string;
		description?: string;
		/** Space under the header: 6px above a form (Create spec), 8px in Share and Settings. */
		gap?: 6 | 8;
	}

	let { title, description, gap = 6 }: Props = $props();
</script>

<!-- `data-window-handle`: a draggable `Modal` moves by its header. -->
<div data-window-handle class="flex flex-none flex-col gap-[4px] px-[20px] pt-[18px] {gap === 8 ? 'pb-[8px]' : 'pb-[6px]'}">
	<h2 class="m-0 text-body font-semibold">{title}</h2>
	{#if description}<p class="m-0 text-small text-fg-muted">{description}</p>{/if}
</div>
