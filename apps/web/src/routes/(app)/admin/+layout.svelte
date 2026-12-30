<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, EmptyState, Skeleton, TextField } from "@yard/shared/ui";
	import AccountSettingsDialog from "#lib/account/AccountSettingsDialog.svelte";
	import { ACCOUNT_PARAM, closeAccount, openAccount, parseAccountTab } from "#lib/account/tabs.ts";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import AdminShell from "#lib/admin/AdminShell.svelte";
	import { adminPaletteRows, adminSection } from "#lib/admin/sections.ts";
	import AuthFrame from "#lib/auth/AuthFrame.svelte";
	import { globalPalette } from "#lib/commands/palette.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let { children } = $props();

	/** The organisation the person was last in: where "Back to …" leads. */
	let orgSlug = $state("");
	onMount(() => {
		void admin.loadClaim();
		const last = localStorage.getItem(LAST_ORG_KEY);
		orgSlug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug ?? "";
	});
	const back = $derived.by(() => {
		const org = auth.orgs.find((o) => o.slug === orgSlug);
		return org ? { href: `/${org.slug}`, label: `Back to ${org.name}` } : { href: "/app", label: "Back to Yard" };
	});

	// The admin sections in the global palette (⌘K, the head's search), under "Admin", while an admin page is open.
	const palette = globalPalette();
	let typed = $state("");
	$effect(() => {
		if (!admin.claim?.isAdmin) return;
		return palette.addSource({
			id: "admin",
			query: (q) => (typed = q),
			rows: () => adminPaletteRows(typed).map((r) => ({ ...r, run: ({ newTab }) => (newTab ? window.open(r.href, "_blank", "noopener") : void goto(r.href)) })),
		});
	});

	// Account settings: a dialog over the admin page, as on every page of an organisation (`?account=security`).
	const accountTab = $derived(parseAccountTab(page.url.searchParams.get(ACCOUNT_PARAM)));
	const current = $derived(adminSection(page.url.pathname));

	async function claim(event: SubmitEvent) {
		event.preventDefault();
		if (await admin.submitClaim()) toasts.show("You are the instance admin");
	}
</script>

<svelte:head><title>{current.label} · Admin · Yard</title></svelte:head>

{#if !admin.claim}
	<div class="admin-loading" aria-busy="true" aria-label="Loading"><Skeleton width={180} /><Skeleton width={320} /></div>
{:else if admin.claim.isAdmin}
	<AdminShell {current} {back} user={auth.user?.name ?? ""} onsearch={() => palette.show("search")} onfeedback={() => feedback.show({})} onaccount={() => void openAccount()}>
		{#snippet notice()}
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
		{/snippet}
		{@render children()}
	</AdminShell>
	{#if accountTab}
		<AccountSettingsDialog user={auth.user} {appearance} tab={accountTab} ontab={(tab) => openAccount(tab)} onclose={() => closeAccount()} feedbackOpen={feedback.open} onfeedback={() => feedback.show({})} />
	{/if}
{:else if !admin.claim.open}
	<!-- Not an admin: the page is not there for them (plan 2.11), and the API answers 403 to anything they try. -->
	<div class="admin-missing" data-page="admin-missing">
		<EmptyState size="page" icon="lock" title="Page not found">
			There is nothing here for this account. If you run this Yard instance, sign in as its admin.
			{#snippet action()}<Button variant="secondary" size="sm" href={back.href}>{back.label}</Button>{/snippet}
		</EmptyState>
	</div>
{:else}
	<AuthFrame>
		<div class="claim" data-page="admin-claim">
			<h1 class="p-h2">Become the instance admin</h1>
			{#if admin.claim.method === "button"}
				<p class="p-c2">This instance has no admin yet, and it lets the first person in without a code (IGNORE_INITIAL_ADMIN). Become its admin?</p>
			{:else}
				<p class="p-c2">This instance has no admin yet. Ask for a code: the server prints it to its console, so only someone who runs the server can finish.</p>
			{/if}
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
			{#if admin.claim.method === "button"}
				<Button variant="primary" size="lg" full loading={admin.busy === "claim"} onclick={() => void admin.submitClaim()}>Become admin</Button>
			{:else if !admin.codeRequested}
				<Button variant="primary" size="lg" full loading={admin.busy === "request"} onclick={() => void admin.requestCode()}>Request admin access</Button>
			{:else}
				<form class="claim" onsubmit={claim}>
					<p class="p-c2">Look in the API's log for <code class="p-mono">admin claim code for …</code> (for example <code class="p-mono">docker compose logs api</code>). It expires in 10 minutes.</p>
					<TextField label="Code from the server's console" name="admin-code" mono autofocus placeholder="0000-0000" value={admin.code} oninput={(v) => (admin.code = v)} />
					<Button variant="primary" type="submit" size="lg" full loading={admin.busy === "claim"} disabled={admin.code.trim().length < 8}>Become admin</Button>
					<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.requestCode()}>Send a new code</Button>
				</form>
			{/if}
		</div>
	</AuthFrame>
{/if}

<style>
	.admin-loading {
		max-width: 1100px;
		margin: 0 auto;
		padding: 36px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.admin-missing {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		background: var(--bg);
	}
	.claim {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.claim :global(p),
	.claim h1 {
		margin: 0;
	}
</style>
