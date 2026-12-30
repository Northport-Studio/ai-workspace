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

<div class="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-auto bg-bg px-3 py-2 font-mono text-(length:--text-sm)/(--lh) text-fg">
	{#if children}{@render children()}{/if}
	{#if direct && !message && !notice}
		<span class="pointer-events-none absolute right-3.5 top-2 z-10 font-sans text-(length:--text-sm)/(--lh) text-(--text-2)" data-terminal-route="direct" title="Connected straight to the computer, not through the API">Direct</span>
	{/if}
	{#if notice && !message}
		<span class="pointer-events-none absolute right-3.5 top-2 z-10 rounded-(--r-2) border border-line bg-(--panel) px-2 py-1 font-sans text-(length:--text-sm)/(--lh) text-fg shadow-overlay" role="status" data-terminal-notice>{notice}</span>
	{/if}
	{#if message}
		<div class="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-bg font-sans text-(length:--text-md)/(--lh) text-(--text-2)" role="status">
			<span>{message}</span>
			{#if onreconnect}<Button size="md" variant="secondary" onclick={() => onreconnect()}>Reconnect</Button>{/if}
		</div>
	{/if}
</div>
