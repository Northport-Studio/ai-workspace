<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import Message from "../../../Message.svelte";
	import { confirmSubscription } from "../../../status.svelte.ts";

	const view = confirmSubscription();
	const token = $derived(page.params.token ?? "");

	$effect(() => {
		const current = token;
		untrack(() => view.load(current));
	});
</script>

<svelte:head><title>Confirm subscription</title></svelte:head>

{#if view.data}
	<Message heading={`Subscribed to ${view.data.page.title}`} text={view.data.message} href={`/status/${encodeURIComponent(view.data.page.slug)}`} linkLabel={`Open ${view.data.page.title} status`} />
{:else if view.error}
	<Message heading="This link is not valid any more" text="Subscribe again from the status page." />
{:else}
	<Message heading="Confirming your subscription" loading />
{/if}
