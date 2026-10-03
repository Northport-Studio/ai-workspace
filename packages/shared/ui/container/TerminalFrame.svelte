<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";

	interface Props {
		/** Status line shown over the body: "Starting shell…", "Runner offline". */
		message?: string;
		/** Shows a Reconnect button under the message. */
		onreconnect?: () => void;
		/** A short confirmation in the top-right corner for a moment: "Copied". */
		notice?: string;
		/** The terminal itself (xterm mounts here). */
		children?: Snippet;
		/** Reached straight on the runner's own address, rather than through the API: a quiet "direct" in the corner. */
		direct?: boolean;
	}

	let { message, onreconnect, notice, children, direct = false }: Props = $props();
</script>

<div class="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-auto bg-bg-deep px-[12px] py-[8px] font-mono text-[12px] leading-[1.6] text-fg-2">
	{#if children}{@render children()}{/if}
	{#if direct && !message && !notice}
		<span class="pointer-events-none absolute right-[14px] top-[8px] z-10 font-mono text-[10px] uppercase tracking-[.08em] text-fg-5" data-terminal-route="direct" title="Connected straight to the runner, not through the API">direct</span>
	{/if}
	{#if notice && !message}
		<span class="pointer-events-none absolute right-[14px] top-[8px] z-10 rounded-[6px] border border-line-2 bg-surface-4 px-[8px] py-[3px] text-[11px] leading-[1.5] text-fg shadow-menu" role="status" data-terminal-notice>{notice}</span>
	{/if}
	{#if message}
		<div class="absolute inset-0 flex flex-col items-center justify-center gap-[10px] bg-bg-deep text-fg-4" role="status">
			<span>{message}</span>
			{#if onreconnect}<Button size="xs" variant="outline" onclick={() => onreconnect()}>Reconnect</Button>{/if}
		</div>
	{/if}
</div>
