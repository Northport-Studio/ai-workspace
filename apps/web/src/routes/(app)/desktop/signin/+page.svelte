<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Skeleton } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { HandoffConfirmState } from "#lib/state/desktop-handoff.svelte.ts";

	const handoff = new HandoffConfirmState(page.url.searchParams.get("code") ?? "");
	onMount(() => void handoff.load());
</script>

<svelte:head><title>Sign in Yard for desktop · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-[8px]" data-page="desktop-signin">
		<h1 class="m-0 text-h2 font-semibold">Sign in Yard for desktop</h1>
		<p class="m-0 text-body text-fg-muted">
			The Yard window on a computer asked to sign in as <span class="break-all text-fg">{auth.user?.email}</span>. Only confirm if you just clicked “Sign in with your browser” there and it shows this code.
		</p>
	</div>

	{#if !handoff.loaded}
		<div class="flex flex-col gap-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !handoff.request}
		<Banner tone="red">{handoff.error ?? "No sign-in is waiting for this code. Start again from Yard for desktop."}</Banner>
	{:else}
		{@const request = handoff.request}
		<div class="flex items-center justify-between gap-[12px] rounded-panel border border-line bg-surface p-[16px]">
			<span class="text-small text-fg-muted">Code</span>
			<span class="font-mono text-h3 text-fg" data-handoff-code>{request.code}</span>
		</div>
		{#if request.status === "pending"}
			{#if handoff.error}<Banner tone="red">{handoff.error}</Banner>{/if}
			<div class="flex flex-col gap-[8px]">
				<Button variant="primary" size="lg" full loading={handoff.busy === "approve"} disabled={handoff.busy !== null} onclick={() => void handoff.answer("approve")}>Confirm and sign in</Button>
				<Button variant="ghost" size="lg" full loading={handoff.busy === "deny"} disabled={handoff.busy !== null} onclick={() => void handoff.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Banner tone="info">Done. Go back to Yard for desktop: the window signs in within a few seconds. You can close this tab.</Banner>
		{:else if request.status === "denied"}
			<Banner tone="info">Refused. Nothing was signed in.</Banner>
		{:else}
			<Banner tone="info">This code has expired. Start again from Yard for desktop.</Banner>
		{/if}
	{/if}
</AuthShell>
