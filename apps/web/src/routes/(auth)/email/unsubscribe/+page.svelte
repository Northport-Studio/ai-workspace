<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Button, Spinner } from "@yard/shared/ui";
	import { categoryLabel, UnsubscribeState } from "#lib/state/email-preferences.svelte.ts";

	const unsubscribe = new UnsubscribeState();
	// The link's signature is the permission: no sign-in needed.
	onMount(() => void unsubscribe.run(page.url.searchParams));
	const label = $derived(unsubscribe.category ? categoryLabel(unsubscribe.category) : null);
</script>

<svelte:head><title>Unsubscribe · Yard</title></svelte:head>

{#if unsubscribe.status === "working"}
	<div class="p-hstack justify-center py-10"><Spinner size={18} /></div>
{:else}
	<div class="p-vstack gap-2" data-page="unsubscribe" data-status={unsubscribe.status}>
		<h1>
			{#if unsubscribe.status === "done"}You are unsubscribed{:else if unsubscribe.status === "invalid"}This link does not work{:else}Could not unsubscribe{/if}
		</h1>
		<p class="auth-lead">
			{#if unsubscribe.status === "done"}
				You won't get <span class="text-(--text)">{label?.toLowerCase()}</span> emails any more. You can turn them back on in your email settings.
			{:else if unsubscribe.status === "invalid"}
				It may have been copied only in part. Nothing was changed; you can choose which emails you get in your settings.
			{:else}
				{unsubscribe.error} Try the link again, or change your email settings after signing in.
			{/if}
		</p>
	</div>
	<Button size="lg" variant="primary" full href="/account/email">Manage email preferences</Button>
{/if}
