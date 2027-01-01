<script lang="ts">
	/*
	 * A public status page (`/status/<slug>`, no sign-in): reads the page's public answer every minute and hands it to
	 * `PublicStatusView` (Pane, w8), with the subscribe form's fields.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import { OVERALL } from "@yard/shared/status";
	import { API_URL } from "#lib/env.ts";
	import PublicStatusView from "#lib/status/PublicStatusView.svelte";
	import Message from "../../Message.svelte";
	import { statusPage, SubscribeForm } from "../../status.svelte.ts";

	const view = statusPage();
	const form = new SubscribeForm();
	const slug = $derived(page.params.slug ?? "");

	$effect(() => {
		const current = slug;
		untrack(() => view.load(current));
		// Fresh every minute, as long as the page is open.
		const timer = setInterval(() => void view.load(current), 60_000);
		return () => clearInterval(timer);
	});

	const data = $derived(view.data);
	const base = $derived(`/status/${encodeURIComponent(slug)}`);
	const incidentHref = (id: string) => `${base}/incidents/${encodeURIComponent(id)}`;
</script>

<svelte:head><title>{data ? `${data.page.title} status` : "Status"}</title></svelte:head>

{#if data}
	<PublicStatusView
		{data}
		historyHref={`${base}/history`}
		feedHref={`${API_URL}/v1/status/${encodeURIComponent(slug)}/feed.atom`}
		{incidentHref}
		email={form.email}
		subscribing={form.busy}
		subscribed={form.done}
		subscribeError={form.error}
		onemail={(v) => (form.email = v)}
		onsubscribe={() => void form.submit(slug)}
	/>
{:else if view.error}
	<Message heading={view.error.status === 404 ? "No status page here" : "Status unavailable"} text={view.error.message} />
{:else}
	<div class="loading" aria-label={OVERALL.unknown.label}><Spinner size={18} /></div>
{/if}

<style>
	.loading {
		display: flex;
		justify-content: center;
		padding: 40px 0;
	}
</style>
