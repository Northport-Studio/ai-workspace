<script lang="ts">
	/* Opens a team app: Yard signs this browser in to the app's host, then goes there. */
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Alert, Button, Spinner } from "@yard/shared/ui";
	import AuthFrame from "#lib/auth/AuthFrame.svelte";
	import { OpenAppState } from "#lib/apps/open-app.svelte.ts";

	const opener = new OpenAppState(page.url.searchParams.get("url") ?? "");
	onMount(() => void opener.open());
</script>

<svelte:head><title>Opening app · Yard</title></svelte:head>

<AuthFrame>
	<div class="p-vstack gap-3" data-page="open-app" data-open-app-state={opener.error ? "error" : "opening"}>
		<h1>{opener.error ? "The app could not be opened" : "Opening the app…"}</h1>
		<p class="auth-small p-mono break-all">{opener.url}</p>
		{#if opener.error}
			<Alert tone="danger" title={opener.error} />
			<Button variant="secondary" size="lg" full href="/">Go back to Yard</Button>
		{:else}
			<div class="p-hstack auth-small gap-2"><Spinner />Signing you in to the app's host</div>
		{/if}
	</div>
	<p class="auth-small">Nothing happening? <a class="p-link" href="/download">Download the Yard app</a></p>
</AuthFrame>
