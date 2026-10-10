<script lang="ts">
	import { API_URL } from "#lib/env.ts";

	interface Props {
		slug: string;
		current: "status" | "history" | null;
		subscriptions: boolean;
	}

	let { slug, current, subscriptions }: Props = $props();
	const base = $derived(`/status/${encodeURIComponent(slug)}`);
	const link = "text-accent-text underline-offset-2 hover:underline";
	const here = "font-semibold text-fg no-underline";
</script>

<nav class="flex flex-wrap gap-x-4 gap-y-1 text-small" aria-label="Status page">
	<a class={current === "status" ? here : link} href={base} aria-current={current === "status" ? "page" : undefined}>Current status</a>
	<a class={current === "history" ? here : link} href={`${base}/history`} aria-current={current === "history" ? "page" : undefined}>History</a>
	<a class={link} href={`${API_URL}/v1/status/${encodeURIComponent(slug)}/feed.atom`}>Atom feed</a>
	{#if subscriptions}<a class={link} href={`${base}#subscribe`}>Subscribe</a>{/if}
</nav>
