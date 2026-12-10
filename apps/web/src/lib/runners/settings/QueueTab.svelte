<script lang="ts">
	/* What runs and waits on the runner, and what failed. Someone who does not manage it sees the counts and only their own turns. */
	import { Button, SettingsSection } from "@yard/shared/ui";
	import type { RunnerQueue } from "../load.svelte.ts";
	import RunnerQueueList from "../RunnerQueueList.svelte";

	interface Props {
		queue: RunnerQueue | null;
		loading?: boolean;
		error?: string | null;
		retrying?: boolean;
		onrefresh: () => void;
		/** Left out for someone who does not manage the runner: the list is read only. */
		onretryall?: () => void;
		/** The caller sees only their own turns. */
		own?: boolean;
	}

	let { queue, loading = false, error = null, retrying = false, onrefresh, onretryall, own = false }: Props = $props();

	const failed = $derived(queue?.counts.failed ?? 0);
</script>

<SettingsSection title="Queue" description="What runs and waits on this computer, what waits for an account's AI usage, and what failed. Retried turns go through the queue like any other.">
	{#snippet aside()}
		<Button variant="ghost" size="sm" disabled={loading} onclick={onrefresh}>{loading ? "Loading…" : "Refresh"}</Button>
		{#if onretryall}
			<span data-runner-retry-all><Button variant="secondary" size="sm" loading={retrying} disabled={!failed} onclick={onretryall}>Retry all failed{failed ? ` (${failed})` : ""}</Button></span>
		{/if}
	{/snippet}
	<RunnerQueueList {queue} {loading} {error} {retrying} {onrefresh} {own} actions={false} />
</SettingsSection>
