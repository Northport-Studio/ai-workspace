<script lang="ts">
	/* The header's "Setup failed" says that it failed; this says why, and offers to try again. */
	import { Banner, Button } from "@yard/shared/ui";

	let { error, retrying, onretry }: { error: string | null | undefined; retrying: boolean; onretry?: () => void } = $props();
</script>

<div class="flex-none border-b border-line px-[12px] py-[8px]" data-chat-setup-failed>
	<Banner tone="red">
		<span class="break-words">Setup failed: {error ?? "the project could not be set up."}</span>
		{#snippet action()}
			{#if onretry}<Button variant="secondary" size="sm" loading={retrying} onclick={onretry}>Retry setup</Button>{/if}
		{/snippet}
	</Banner>
</div>
