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
	const showImage = $derived(!!src && !uploading);
</script>

<div class="flex h-full flex-col gap-[7px] rounded-[12px] border border-line-soft bg-surface-3 p-[8px] leading-[normal]">
	<div class={cx("relative overflow-hidden rounded-[7px]", fill && "min-h-0 flex-1", !showImage && "placeholder-stripes")} style={fill ? undefined : `height:${height}px`}>
		{#if showImage}
			<img {src} alt={name} draggable="false" class={cx("h-full w-full select-none", fill ? "object-contain" : "object-cover")} />
		{/if}
		{#if uploading}
			<div
				role="progressbar"
				aria-label="Uploading {name}"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={percent}
				class="absolute inset-x-[8px] bottom-[8px] h-[3px] overflow-hidden rounded-[2px] bg-line-2"
			>
				<div class="h-full rounded-[2px] bg-accent transition-[width] duration-150" style="width:{percent}%"></div>
			</div>
		{/if}
	</div>
	<span class="flex flex-none gap-[8px] font-mono text-[11px] text-fg-3">
		<span class="min-w-0 flex-1 truncate">{name}</span>
		{#if uploading}<span class="flex-none text-fg-4">{percent}%</span>{/if}
	</span>
</div>
