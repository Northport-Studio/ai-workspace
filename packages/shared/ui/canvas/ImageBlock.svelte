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

<div class="flex h-full flex-col gap-[7px] rounded-(--r-3) border border-line bg-(--panel) p-[8px]">
	<div class={cx("relative overflow-hidden rounded-(--r-2)", fill && "min-h-0 flex-1", !showImage && "placeholder-stripes")} style={fill ? undefined : `height:${height}px`}>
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
				class="absolute inset-x-[8px] bottom-[8px] h-[3px] overflow-hidden rounded-(--r-2) bg-line-strong"
			>
				<div class="h-full rounded-(--r-2) bg-accent-text transition-[width] duration-150" style="width:{percent}%"></div>
			</div>
		{/if}
	</div>
	<span class="flex flex-none gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span class="min-w-0 flex-1 truncate">{name}</span>
		{#if uploading}<span class="flex-none text-(--text-2)">{percent}%</span>{/if}
	</span>
</div>
