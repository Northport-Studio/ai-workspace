<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Alert, Button, Checkbox, Skeleton } from "@yard/shared/ui";
	import AuthFrame from "#lib/auth/AuthFrame.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { CliLoginState } from "#lib/state/cli-login.svelte.ts";
	import { SCOPE_INFO } from "#lib/state/api-keys.svelte.ts";

	const login = new CliLoginState(page.url.searchParams.get("code") ?? "");
	onMount(() => void login.load());
</script>

<svelte:head><title>Sign in the yard CLI · Yard</title></svelte:head>

<AuthFrame>
	<div class="p-vstack gap-2" data-page="cli-login">
		<h1>Sign in the yard CLI</h1>
		<p class="auth-lead">
			A terminal asked to act as <b class="break-all">{auth.user?.email}</b>. Only confirm if you just ran <code class="p-mono">yard login</code> and it shows this code.
		</p>
	</div>

	{#if !login.loaded}
		<div class="p-vstack gap-2" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !login.request}
		<Alert tone="danger" title={login.error ?? "No sign-in is waiting for this code. Run yard login again."} />
	{:else}
		{@const request = login.request}
		<div class="p-list lined cli-request">
			<div class="p-row tall">
				<span class="p-row-title p-c2">Code</span>
				<span class="p-mono cli-code" data-cli-code>{request.code}</span>
			</div>
			<div class="p-row tall">
				<span class="p-row-title p-c2">Device</span>
				<span class="p-mono truncate">{request.hostname}</span>
			</div>
		</div>
		<!-- What the key may do: fixed by the CLI's request, so shown checked and read-only. -->
		<fieldset class="cli-scopes">
			<legend class="auth-small">It will be allowed to</legend>
			{#each request.scopes as scope (scope)}<Checkbox checked disabled label={SCOPE_INFO[scope].label} />{/each}
		</fieldset>
		{#if request.status === "pending"}
			{#if login.error}<Alert tone="danger" title={login.error} />{/if}
			<div class="p-vstack gap-2">
				<Button variant="primary" size="lg" full loading={login.busy === "approve"} disabled={login.busy !== null} onclick={() => void login.answer("approve")}>Confirm and sign in</Button>
				<Button variant="ghost" size="lg" full loading={login.busy === "deny"} disabled={login.busy !== null} onclick={() => void login.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Alert tone="success" title="Done. Go back to the terminal: the CLI is signed in.">It is listed in your account, under API keys.</Alert>
		{:else if request.status === "denied"}
			<Alert tone="info" title="Refused. The terminal is told so; nothing was signed in." />
		{:else}
			<Alert tone="warning" title="This code has expired. Run yard login again." />
		{/if}
	{/if}
</AuthFrame>

<style>
	.cli-request {
		border: 1px solid var(--line);
		border-radius: var(--r-2);
	}
	.cli-request > .p-row:last-child {
		border-bottom: 0;
	}
	.cli-code {
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.cli-scopes {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		margin: 0;
		border: none;
		padding: 0;
	}
	.cli-scopes legend {
		margin-bottom: var(--s1);
		padding: 0;
	}
</style>
