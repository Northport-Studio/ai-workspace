<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, PageHeader, SettingsLayout, Skeleton, TextField } from "@yard/shared/ui";
	import { admin, ADMIN_SECTIONS } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let { children } = $props();

	onMount(() => void admin.loadClaim());

	const path = $derived(page.url.pathname.replace(/\/$/, ""));
	const items = $derived(ADMIN_SECTIONS.map((s) => ({ id: s.id || "overview", label: s.label, href: s.id ? `/admin/${s.id}` : "/admin", active: path === (s.id ? `/admin/${s.id}` : "/admin") })));

	async function claim(event: SubmitEvent) {
		event.preventDefault();
		if (await admin.submitClaim()) toasts.show("You are the instance admin");
	}
</script>

<svelte:head><title>Admin · Yard</title></svelte:head>

{#if !admin.claim}
	<div class="mx-auto flex max-w-[1100px] flex-col gap-[10px] px-[16px] pt-[36px] md:px-[32px]" aria-busy="true" aria-label="Loading"><Skeleton width={180} /><Skeleton width={320} /></div>
{:else if admin.claim.isAdmin}
	<div class="min-h-screen bg-bg text-fg">
		<div class="mx-auto box-content flex max-w-[1100px] flex-col gap-[22px] px-[16px] pb-[60px] pt-[24px] md:px-[32px] md:pt-[36px]" data-page="admin">
			<a href="/app" class="-mb-[8px] self-start text-small text-fg-muted hover:text-fg">← Back to app</a>
			<PageHeader title="Admin" description="This instance as a whole: counts and settings, never the contents of anyone's workspaces." />
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
			<SettingsLayout {items} label="Admin">
				{@render children()}
			</SettingsLayout>
		</div>
	</div>
{:else}
	<AuthShell>
		<div class="flex flex-col gap-[8px]" data-page="admin-claim">
			<h1 class="m-0 text-h2 font-semibold">Admin</h1>
			{#if !admin.claim.open}
				<p class="m-0 text-small text-fg-muted">This page is for the people who run this Yard instance. Ask one of them if you need something changed.</p>
			{:else if admin.claim.method === "button"}
				<p class="m-0 text-small text-fg-muted">This instance has no admin yet, and it lets the first person in without a code (IGNORE_INITIAL_ADMIN). Become its admin?</p>
			{:else}
				<p class="m-0 text-small text-fg-muted">This instance has no admin yet. Ask for a code: the server prints it to its console, so only someone who runs the server can finish.</p>
			{/if}
		</div>
		{#if admin.claim.open}
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
			{#if admin.claim.method === "button"}
				<Button variant="primary" full loading={admin.busy === "claim"} onclick={() => void admin.submitClaim()} class="rounded-panel! p-[12px]! text-small!!">Become admin</Button>
			{:else if !admin.codeRequested}
				<Button variant="primary" full loading={admin.busy === "request"} onclick={() => void admin.requestCode()} class="rounded-panel! p-[12px]! text-small!!">Request admin access</Button>
			{:else}
				<form class="contents" onsubmit={claim}>
					<p class="m-0 text-small text-fg-muted">
						Look in the API's log for <code class="font-mono text-fg-muted">admin claim code for …</code> (for example <code class="font-mono text-fg-muted">docker compose logs api</code>). It expires in 10 minutes.
					</p>
					<TextField label="Code from the server's console" name="admin-code" mono autofocus placeholder="0000-0000" value={admin.code} oninput={(v) => (admin.code = v)} />
					<Button variant="primary" type="submit" full loading={admin.busy === "claim"} disabled={admin.code.trim().length < 8} class="rounded-panel! p-[12px]! text-small!!">Become admin</Button>
					<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.requestCode()}>Send a new code</Button>
				</form>
			{/if}
		{/if}
	</AuthShell>
{/if}
