<script lang="ts">
	/*
	 * Uploads in flight (A11): a card at the bottom corner of the folder with the whole batch's share done and a row
	 * per file (its bar, Cancel while going, Retry when it failed). Draws an `UploadQueue`'s entries; stateless.
	 */
	import { formatBytes } from "@yard/shared";
	import { Icon, IconButton, Progress } from "@yard/shared/ui";
	import type { UploadEntry } from "#lib/uploads-queue.svelte.ts";

	interface Props {
		entries: UploadEntry[];
		/** 0–1 over every file. */
		progress: number;
		active: number;
		oncancel: (id: string) => void;
		onretry: (id: string) => void;
		ondismiss: (id: string) => void;
		onclear: () => void;
	}

	let { entries, progress, active, oncancel, onretry, ondismiss, onclear }: Props = $props();

	const failed = $derived(entries.filter((e) => e.status === "failed").length);
	const title = $derived(active ? `Uploading ${active} of ${entries.length}` : failed ? `${failed} could not be uploaded` : `Uploaded ${entries.filter((e) => e.status === "done").length}`);
</script>

{#if entries.length}
	<div class="flex w-80 flex-col overflow-hidden rounded-(--r-3) border border-(--line) bg-(--raised) shadow-(--shadow-2)" role="status" aria-live="polite" data-upload-progress>
		<div class="flex items-center gap-2 px-3 pt-2.5 pb-2">
			<Icon name={active ? "upload" : failed ? "circle-alert" : "circle-check"} size={15} class={failed && !active ? "text-(--danger-text)" : "text-(--text-2)"} />
			<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium">{title}</span>
			{#if !active}<IconButton size={24} label="Close" onclick={onclear}><Icon name="x" class="p-i" /></IconButton>{/if}
		</div>
		{#if active}<Progress value={progress * 100} label={title} class="mx-3 mb-2" />{/if}
		<ul class="m-0 max-h-56 list-none overflow-auto border-t border-(--line) p-0">
			{#each entries as entry (entry.id)}
				<li class="flex items-center gap-2 px-3 py-1.5" data-upload={entry.status}>
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<div class="flex items-baseline gap-2">
							<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh)">{entry.name}</span>
							<span class="p-c3 shrink-0">
								{#if entry.status === "uploading"}{Math.round(entry.progress * 100)}%{:else if entry.status === "queued"}Waiting{:else if entry.status === "done"}{formatBytes(entry.size, "")}{:else if entry.status === "cancelled"}Cancelled{:else}Failed{/if}
							</span>
						</div>
						{#if entry.status === "uploading"}<Progress value={entry.progress * 100} label="Uploading {entry.name}" />{/if}
						{#if entry.error}<span class="truncate text-(length:--text-xs)/(--lh) text-(--danger-text)" title={entry.error}>{entry.error}</span>{/if}
					</div>
					{#if entry.status === "uploading" || entry.status === "queued"}
						<IconButton size={24} label="Cancel {entry.name}" onclick={() => oncancel(entry.id)}><Icon name="x" class="p-i" /></IconButton>
					{:else if entry.status === "failed" || entry.status === "cancelled"}
						<IconButton size={24} label="Retry {entry.name}" onclick={() => onretry(entry.id)}><Icon name="rotate-ccw" class="p-i" /></IconButton>
						<IconButton size={24} label="Dismiss {entry.name}" onclick={() => ondismiss(entry.id)}><Icon name="x" class="p-i" /></IconButton>
					{:else}
						<Icon name="check" size={14} class="text-(--text-2)" />
					{/if}
				</li>
			{/each}
		</ul>
	</div>
{/if}
