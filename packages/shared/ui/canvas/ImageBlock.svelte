<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** File name shown under the preview. */
		name: string;
		/** Image URL; while empty the striped placeholder shows. */
		src?: string;
		uploading?: boolean;
		/** Upload progress, 0–1. */
		progress?: number;
		/** Height of the image area in px. */
		height?: number;
		/** The block has a size of its own: the picture takes all the room there is and is shown whole. */
		fill?: boolean;
	}

	let { name, src, uploading = false, progress = 0, height = 120, fill = false }: Props = $props();

	const percent = $derived(Math.round(Math.min(1, Math.max(0, progress)) * 100));
	/** The `src` the browser could not draw (an empty file, text named `.png`, a HEIC): the placeholder says so instead of a broken-image icon. */
	let broken = $state<string | null>(null);
	const failed = $derived(!!src && broken === src);
	const showImage = $derived(!!src && !uploading && !failed);
</script>

<div class="flex h-full flex-col gap-[7px] rounded-panel border border-line bg-surface p-[8px]">
	<div class={cx("relative overflow-hidden rounded-control", fill && "min-h-0 flex-1", !showImage && "placeholder-stripes")} style={fill ? undefined : `height:${height}px`}>
		{#if showImage}
			<img {src} alt={name} draggable="false" class={cx("h-full w-full select-none", fill ? "object-contain" : "object-cover")} onerror={() => (broken = src ?? null)} />
		{:else if failed}
			<p class="absolute inset-0 flex items-center justify-center p-[8px] text-center text-small text-fg-muted" data-image-broken>This picture cannot be shown</p>
		{/if}
		{#if uploading}
			<div
				role="progressbar"
				aria-label="Uploading {name}"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={percent}
				class="absolute inset-x-[8px] bottom-[8px] h-[3px] overflow-hidden rounded-control bg-line-strong"
			>
				<div class="h-full rounded-control bg-accent-text transition-[width] duration-150" style="width:{percent}%"></div>
			</div>
		{/if}
	</div>
	<span class="flex flex-none gap-2 text-small text-fg-muted">
		<span class="min-w-0 flex-1 truncate">{name}</span>
		{#if uploading}<span class="flex-none text-fg-muted">{percent}%</span>{/if}
	</span>
</div>
