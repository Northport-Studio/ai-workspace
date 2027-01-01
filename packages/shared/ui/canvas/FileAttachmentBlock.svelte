<script lang="ts">
	import Tag from "../Tag.svelte";

	interface Props {
		/** File name. */
		name: string;
		/** Already formatted size, e.g. `2.4 MB`. */
		size: string;
		/** Short type label, e.g. `PDF`. */
		type: string;
		/** Where it is in the workspace, e.g. `uploads/report.pdf`. */
		path?: string;
		uploading?: boolean;
		/** Upload progress, 0–1. */
		progress?: number;
	}

	let { name, size, type, path, uploading = false, progress = 0 }: Props = $props();

	const percent = $derived(Math.round(Math.min(1, Math.max(0, progress)) * 100));
</script>

<div class="flex h-full flex-col gap-1.5 overflow-hidden rounded-(--r-3) border border-line bg-(--panel) p-3">
	<span class="flex"><Tag>File</Tag></span>
	<span class="break-words text-(length:--text-md)/(--lh) font-semibold">{name}</span>
	{#if path}<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={path} data-file-path>{path}</span>{/if}
	<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">
		{[size, type].filter(Boolean).join(", ")}{#if uploading}, uploading {percent}%{/if}
	</span>
	{#if uploading}
		<div
			role="progressbar"
			aria-label="Uploading {name}"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			class="mt-[2px] h-[3px] overflow-hidden rounded-(--r-2) bg-line-strong"
		>
			<div class="h-full rounded-(--r-2) bg-accent-text transition-[width] duration-150" style="width:{percent}%"></div>
		</div>
	{/if}
</div>
