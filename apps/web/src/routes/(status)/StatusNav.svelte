<script lang="ts">
	import { API_URL } from "#lib/env.ts";

	interface Props {
		slug: string;
		current: "status" | "history" | null;
		subscriptions: boolean;
	}

	let { slug, current, subscriptions }: Props = $props();
	const base = $derived(`/status/${encodeURIComponent(slug)}`);
</script>

<nav class="status-nav" aria-label="Status page">
	<a class="p-link" href={base} aria-current={current === "status" ? "page" : undefined}>Current status</a>
	<a class="p-link" href={`${base}/history`} aria-current={current === "history" ? "page" : undefined}>History</a>
	<a class="p-link" href={`${API_URL}/v1/status/${encodeURIComponent(slug)}/feed.atom`}>Atom feed</a>
	{#if subscriptions}<a class="p-link" href={`${base}#subscribe`}>Subscribe</a>{/if}
</nav>

<style>
	.status-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		font-size: var(--text-sm);
	}
	.status-nav a[aria-current="page"] {
		color: var(--text);
		font-weight: 600;
		text-decoration: none;
	}
</style>
