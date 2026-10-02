<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";

	interface Props {
		/** Status line shown over the body: "Starting shell…", "Runner offline". */
		message?: string;
		/** Shows a Reconnect button under the message. */
		onreconnect?: () => void;
		/** The terminal itself (xterm mounts here). */
		children?: Snippet;
	}

	let { message, onreconnect, children }: Props = $props();
</script>

<div class="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-auto bg-bg-deep px-[12px] py-[8px] font-mono text-[12px] leading-[1.6] text-fg-2">
	{#if children}{@render children()}{/if}
	{#if message}
		<div class="absolute inset-0 flex flex-col items-center justify-center gap-[10px] bg-bg-deep text-fg-4" role="status">
			<span>{message}</span>
			{#if onreconnect}<Button size="xs" variant="outline" onclick={() => onreconnect()}>Reconnect</Button>{/if}
		</div>
	{/if}
</div>
