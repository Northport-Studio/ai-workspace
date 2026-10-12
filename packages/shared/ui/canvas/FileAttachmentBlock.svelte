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

<div class="flex h-full flex-col gap-1.5 overflow-hidden rounded-panel border border-line bg-surface p-3">
	<span class="flex"><Tag>File</Tag></span>
	<span class="break-words text-body font-semibold">{name}</span>
	{#if path}<span class="truncate font-mono text-small text-fg-muted" title={path} data-file-path>{path}</span>{/if}
	<span class="truncate text-small text-fg-muted">
		{[size, type].filter(Boolean).join(", ")}{#if uploading}, uploading {percent}%{/if}
	</span>
	{#if uploading}
		<div
			role="progressbar"
			aria-label="Uploading {name}"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			class="mt-[2px] h-[3px] overflow-hidden rounded-control bg-line-strong"
		>
			<div class="h-full rounded-control bg-accent-text transition-[width] duration-150" style="width:{percent}%"></div>
		</div>
	{/if}
</div>
