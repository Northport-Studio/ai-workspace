<script lang="ts">
	/*
	 * The files, docs and blocks a comment has attached, or the one being written: a chip each, with its upload's
	 * progress while it goes up, its error and Retry when it stopped, and a remove button while it is still a draft.
	 * A saved comment's chips are links (a file in Files, a doc's page).
	 */
	import Icon from "../Icon.svelte";
	import type { CommentAttachmentChip } from "./comment-item.ts";

	interface Props {
		items: CommentAttachmentChip[];
		/** The draft's chips: each can be taken off. */
		onremove?: (id: string) => void;
		/** "Retry" on a chip whose upload stopped. */
		onretry?: (id: string) => void;
		label?: string;
	}

	let { items, onremove, onretry, label = "Attached" }: Props = $props();
</script>

<ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={label} data-comment-attachments>
	{#each items as item (item.id)}
		{@const pending = item.progress !== undefined && item.progress < 1 && !item.error}
		<li
			class={["relative flex h-6 max-w-full items-center gap-1 overflow-hidden rounded-control border pl-1.5 text-small", onremove ? "pr-0.5" : "pr-1.5", item.error ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-surface text-fg"]}
			data-comment-attachment={item.label}
			data-attachment-state={item.error ? "failed" : pending ? "uploading" : "ready"}
			title={item.error ?? item.label}
		>
			{#if item.thumb}<img src={item.thumb} alt="" class="size-4 flex-none rounded-control object-cover" />{:else}<Icon name={item.icon} size={12} class="flex-none opacity-70" />{/if}
			{#if item.href && !onremove}<a class="min-w-0 truncate text-fg no-underline hover:underline" href={item.href}>{item.label}</a>{:else}<span class="min-w-0 truncate">{item.label}</span>{/if}
			{#if pending}<span class="flex-none tabular-nums text-fg-muted">{Math.round((item.progress ?? 0) * 100)}%</span>{/if}
			{#if item.error && onretry}<button type="button" class="flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-current hover:bg-surface-hover" data-attachment-retry onclick={() => onretry(item.id)}>Retry</button>{/if}
			{#if onremove}<button type="button" aria-label="Remove {item.label}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-current opacity-70 hover:bg-surface-hover hover:opacity-100" onclick={() => onremove(item.id)}><Icon name="close" size={10} /></button>{/if}
			{#if pending}
				<span
					class="absolute bottom-0 left-0 h-[2px] bg-info"
					style="width:{Math.round((item.progress ?? 0) * 100)}%"
					role="progressbar"
					aria-label="Uploading {item.label}"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round((item.progress ?? 0) * 100)}
				></span>
			{/if}
		</li>
	{/each}
</ul>
