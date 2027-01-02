<script lang="ts">
	import { Button, EmptyState } from "@yard/shared/ui";

	/** What an address without a page shows: what happened, and the way back. */
	interface Props {
		status: number;
		message: string;
		/** Where "Go home" leads. */
		home: string;
	}
	let { status, message, home }: Props = $props();
	const missing = $derived(status === 404);
</script>

<EmptyState size="page" title={missing ? "There is no page at this address" : "This page could not open"} icon="search">
	{missing ? "It may have been moved, renamed or deleted." : message}
	{#snippet action()}<Button href={home}>Go home</Button>{/snippet}
</EmptyState>
