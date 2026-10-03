<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Pill, Skeleton } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { CliLoginState } from "#lib/state/cli-login.svelte.ts";
	import { SCOPE_INFO } from "#lib/state/api-keys.svelte.ts";

	const login = new CliLoginState(page.url.searchParams.get("code") ?? "");
	onMount(() => void login.load());
</script>

<svelte:head><title>Sign in the yard CLI · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-[8px]" data-page="cli-login">
		<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Sign in the yard CLI</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3">
			A terminal asked to act as <span class="break-all text-fg">{auth.user?.email}</span>. Only confirm if you just ran <code class="font-mono text-[13px] text-fg">yard login</code> and it shows this code.
		</p>
	</div>

	{#if !login.loaded}
		<div class="flex flex-col gap-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !login.request}
		<Banner tone="red">{login.error ?? "No sign-in is waiting for this code. Run yard login again."}</Banner>
	{:else}
		{@const request = login.request}
		<div class="flex flex-col gap-[12px] rounded-[12px] border border-line bg-surface-2 p-[16px]">
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-[12.5px] text-fg-4">Code</span>
				<span class="font-mono text-[20px] tracking-[.12em] text-fg" data-cli-code>{request.code}</span>
			</div>
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-[12.5px] text-fg-4">Computer</span>
				<span class="truncate text-[13.5px] text-fg">{request.hostname}</span>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-[8px]">
				<span class="text-[12.5px] text-fg-4">May</span>
				<span class="flex flex-wrap justify-end gap-[6px]">
					{#each request.scopes as scope (scope)}<Pill>{SCOPE_INFO[scope].label}</Pill>{/each}
				</span>
			</div>
		</div>
		{#if request.status === "pending"}
			{#if login.error}<Banner tone="red">{login.error}</Banner>{/if}
			<div class="flex flex-col gap-[8px]">
				<Button full loading={login.busy === "approve"} disabled={login.busy !== null} onclick={() => void login.answer("approve")} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Confirm and sign in</Button>
				<Button full variant="ghost" loading={login.busy === "deny"} disabled={login.busy !== null} onclick={() => void login.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Banner tone="info">Done. Go back to the terminal: the CLI is signed in. It shows under Account → API keys.</Banner>
		{:else if request.status === "denied"}
			<Banner tone="info">Refused. The terminal is told so; nothing was signed in.</Banner>
		{:else}
			<Banner tone="info">This code has expired. Run yard login again.</Banner>
		{/if}
	{/if}
</AuthShell>
