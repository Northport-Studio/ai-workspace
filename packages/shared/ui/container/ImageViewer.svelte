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
	/** The `src` the browser could not draw: the placeholder shows its name instead of a broken-image icon. */
	let broken = $state<string | null>(null);

	const base = $derived(natural && room ? Math.min(natural, Math.max(120, room - 48)) : 0);
</script>

<!-- Focusable so the keyboard can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div role="region" aria-label={name} tabindex="0" class="flex min-h-0 flex-1 overflow-auto bg-bg" bind:clientWidth={room}>
	{#if src && broken !== src}
		<img
			{src}
			alt={name}
			class="m-auto block max-w-none flex-none rounded-panel border border-line"
			style={base ? `width:${Math.round(base * zoom)}px` : "max-width:100%"}
			onload={(e) => (natural = (e.currentTarget as HTMLImageElement).naturalWidth)}
			onerror={() => (broken = src)}
		/>
	{:else}
		<div
			class="m-auto flex max-w-full flex-none flex-col items-center justify-center gap-1 rounded-panel border border-line bg-bg-subtle p-4 text-center font-mono text-small text-fg-muted [overflow-wrap:anywhere]"
			style="width:{Math.round(520 * zoom)}px;height:{Math.round(360 * zoom)}px"
			data-image-broken={src ? "" : undefined}
		>
			<span>{name}</span>
			{#if src}<span class="font-sans">This picture cannot be shown</span>{/if}
		</div>
	{/if}
</div>
