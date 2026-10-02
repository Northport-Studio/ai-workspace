<script lang="ts">
	interface Props {
		src?: string;
		/** File name: the alt text, and the label of the placeholder. */
		name: string;
		/** 1 = 100%. */
		zoom: number;
	}

	let { src, name, zoom }: Props = $props();

	// Visual only: the image's own width and the room it has, so 100% never overflows.
	let natural = $state(0);
	let room = $state(0);

	const base = $derived(natural && room ? Math.min(natural, Math.max(120, room - 48)) : 0);
</script>

<div class="flex min-h-0 flex-1 overflow-auto bg-input" bind:clientWidth={room}>
	{#if src}
		<img
			{src}
			alt={name}
			class="m-auto block max-w-none flex-none rounded-[10px] border border-line-soft"
			style={base ? `width:${Math.round(base * zoom)}px` : "max-width:100%"}
			onload={(e) => (natural = (e.currentTarget as HTMLImageElement).naturalWidth)}
		/>
	{:else}
		<div
			class="placeholder-stripes m-auto flex flex-none items-center justify-center rounded-[10px] border border-line-soft font-mono text-[12px] text-fg-6"
			style="width:{Math.round(520 * zoom)}px;height:{Math.round(360 * zoom)}px"
		>
			{name}
		</div>
	{/if}
</div>
