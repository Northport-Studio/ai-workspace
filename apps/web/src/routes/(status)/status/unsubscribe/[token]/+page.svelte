<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import Message from "../../../Message.svelte";
	import { unsubscribe } from "../../../status.svelte.ts";

	const view = unsubscribe();
	const token = $derived(page.params.token ?? "");

	$effect(() => {
		const current = token;
		untrack(() => view.load(current));
	});
</script>

<svelte:head><title>Unsubscribe</title></svelte:head>

{#if view.data}
	<Message heading="You are unsubscribed" text={view.data.message} href={`/status/${encodeURIComponent(view.data.page.slug)}`} linkLabel={`Open ${view.data.page.title} status`} />
{:else if view.error}
	<Message heading="Nothing to unsubscribe" text="This address is not subscribed (any more)." />
{:else}
	<Message heading="Unsubscribing" loading />
{/if}
