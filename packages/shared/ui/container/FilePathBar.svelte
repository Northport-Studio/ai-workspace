<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		path: string;
		/** Right-aligned hint, e.g. "worktree file · saved on edit". */
		note?: string;
		/** Unsaved changes: shows an amber dot before the path. */
		dirty?: boolean;
		/** Trailing buttons (Save, Revert, …). */
		actions?: Snippet;
	}

	let { path, note, dirty = false, actions }: Props = $props();
</script>

<div class="flex flex-none items-center gap-[8px] border-b border-paper-line px-[12px] py-[8px] font-mono text-[11.5px] text-ink-4">
	{#if dirty}<span class="h-[7px] w-[7px] flex-none rounded-full bg-paper-amber" role="img" aria-label="Unsaved changes" title="Unsaved changes"></span>{/if}
	<span class="min-w-0 flex-1 truncate">{path}</span>
	{#if note}<span class="flex-none whitespace-nowrap">{note}</span>{/if}
	{#if actions}{@render actions()}{/if}
</div>
