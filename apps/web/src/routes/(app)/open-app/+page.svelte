<script lang="ts">
	/* Opens a team app: Yard signs this browser in to the app's host, then goes there. */
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Spinner } from "@yard/shared/ui";
	import { OpenAppState } from "#lib/apps/open-app.svelte.ts";

	const opener = new OpenAppState(page.url.searchParams.get("url") ?? "");
	onMount(() => void opener.open());
</script>

<svelte:head><title>Opening app · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-[12px]" data-page="open-app" data-open-app-state={opener.error ? "error" : "opening"}>
		<h1 class="m-0 text-[24px] font-semibold tracking-[-.02em]">{opener.error ? "The app could not be opened" : "Opening the app…"}</h1>
		<p class="m-0 break-all font-mono text-[12.5px] text-fg-4">{opener.url}</p>
		{#if opener.error}
			<Banner tone="red">{opener.error}</Banner>
			<div><Button variant="outline" size="sm" href="/">Back to Yard</Button></div>
		{:else}
			<div class="flex items-center gap-[8px] text-[13px] text-fg-3"><Spinner />Signing you in to the app's host</div>
		{/if}
	</div>
</AuthShell>
