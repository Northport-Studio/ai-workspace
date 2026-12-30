<script lang="ts">
	import type { Snippet } from "svelte";
	import Status from "../Status.svelte";

	interface Props {
		path: string;
		/** Right-aligned hint, e.g. "Worktree file, saved on edit". */
		note?: string;
		/** Unsaved changes: says so before the path. */
		dirty?: boolean;
		/** Trailing buttons (Save, Revert, …). */
		actions?: Snippet;
	}

	let { path, note, dirty = false, actions }: Props = $props();
</script>

<!-- In a narrow or short pane (`pane-compact:`) the note is said, not shown, and the buttons scroll sideways when they still do not fit. -->
<div class="flex min-h-11 flex-none items-center gap-2 border-b border-line px-3 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) pane-compact:gap-1.5 pane-compact:overflow-x-auto pane-compact:px-2 pane-compact:[scrollbar-width:thin]">
	{#if dirty}<Status variant="plain" tone="warn" label="Unsaved" title="Unsaved changes" />{/if}
	<span class="min-w-0 flex-1 truncate font-mono">{path}</span>
	{#if note}<span class="flex-none whitespace-nowrap pane-compact:sr-only">{note}</span>{/if}
	{#if actions}{@render actions()}{/if}
</div>
