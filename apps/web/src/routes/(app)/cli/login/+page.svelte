<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Skeleton, Tag } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { CliLoginState } from "#lib/state/cli-login.svelte.ts";
	import { SCOPE_INFO } from "#lib/state/api-keys.svelte.ts";

	const login = new CliLoginState(page.url.searchParams.get("code") ?? "");
	onMount(() => void login.load());
</script>

<svelte:head><title>Sign in the yard CLI · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-[8px]" data-page="cli-login">
		<h1 class="m-0 text-h2 font-semibold">Sign in the yard CLI</h1>
		<p class="m-0 text-body text-fg-muted">
			A terminal asked to act as <span class="break-all text-fg">{auth.user?.email}</span>. Only confirm if you just ran <code class="font-mono text-small text-fg">yard server connect</code> and it shows this code.
		</p>
	</div>

	{#if !login.loaded}
		<div class="flex flex-col gap-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !login.request}
		<Banner tone="red">{login.error ?? "No sign-in is waiting for this code. Run yard server connect again."}</Banner>
	{:else}
		{@const request = login.request}
		<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-surface p-[16px]">
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-small text-fg-muted">Code</span>
				<span class="font-mono text-h3 text-fg" data-cli-code>{request.code}</span>
			</div>
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-small text-fg-muted">Computer</span>
				<span class="truncate font-mono text-small text-fg">{request.hostname}</span>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-[8px]">
				<span class="text-small text-fg-muted">May</span>
				<span class="flex flex-wrap justify-end gap-[6px]">
					{#each request.scopes as scope (scope)}<Tag>{SCOPE_INFO[scope].label}</Tag>{/each}
				</span>
			</div>
		</div>
		{#if request.status === "pending"}
			{#if login.error}<Banner tone="red">{login.error}</Banner>{/if}
			<div class="flex flex-col gap-[8px]">
				<Button variant="primary" size="lg" full loading={login.busy === "approve"} disabled={login.busy !== null} onclick={() => void login.answer("approve")} >Confirm and sign in</Button>
				<Button variant="ghost" size="lg" full loading={login.busy === "deny"} disabled={login.busy !== null} onclick={() => void login.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Banner tone="info">Done. Go back to the terminal: the CLI is signed in. It is listed in your account, under API keys.</Banner>
		{:else if request.status === "denied"}
			<Banner tone="info">Refused. The terminal is told so; nothing was signed in.</Banner>
		{:else}
			<Banner tone="info">This code has expired. Run yard server connect again.</Banner>
		{/if}
	{/if}
</AuthShell>
