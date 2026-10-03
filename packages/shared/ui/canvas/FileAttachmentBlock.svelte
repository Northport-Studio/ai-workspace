<script lang="ts">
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

<div class="flex h-full flex-col gap-[5px] overflow-hidden rounded-[12px] border border-line-soft bg-surface-3 p-[12px] leading-[normal]">
	<span class="font-mono text-[10px] text-fg-4">FILE</span>
	<span class="break-words text-[13px] font-medium">{name}</span>
	{#if path}<span class="truncate font-mono text-[11px] text-fg-5" title={path} data-file-path>{path}</span>{/if}
	<span class="truncate font-mono text-[11px] text-fg-4">
		{size} · {type}{#if uploading}{" "}· uploading {percent}%{/if}
	</span>
	{#if uploading}
		<div
			role="progressbar"
			aria-label="Uploading {name}"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			class="mt-[2px] h-[3px] overflow-hidden rounded-[2px] bg-line-2"
		>
			<div class="h-full rounded-[2px] bg-accent transition-[width] duration-150" style="width:{percent}%"></div>
		</div>
	{/if}
</div>
