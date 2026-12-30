<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, PageHeader, SettingsLayout, Skeleton, TextField } from "@yard/shared/ui";
	import AccountSettingsDialog from "#lib/account/AccountSettingsDialog.svelte";
	import { ACCOUNT_PARAM, closeAccount, openAccount, parseAccountTab } from "#lib/account/tabs.ts";
	import { admin, ADMIN_SECTIONS } from "#lib/admin/admin.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { hotkeys } from "#lib/hotkeys.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import AppTopBar from "#lib/workspace/AppTopBar.svelte";
	import { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";

	let { children } = $props();

	/** The organisation the person was last in: where the breadcrumb's list, search and "Create workspace" lead back to. */
	let orgSlug = $state("");
	onMount(() => {
		void admin.loadClaim();
		const last = localStorage.getItem(LAST_ORG_KEY);
		orgSlug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug ?? "";
	});

	// The same top bar as every other page: "Instance admin" in the breadcrumb, Settings, notifications and the account.
	const nav = new WorkspaceNav(
		() => undefined,
		() => orgSlug,
	);
	const palette = new CommandPalette({
		session: () => null,
		orgSlug: () => orgSlug,
		orgAdmin: () => false,
		canTerminal: () => false,
		newWorkspace: () => void goto(orgSlug ? `/${orgSlug}` : "/app"),
		share: () => {},
		signOut: async () => {
			if (await auth.signOut()) await goto("/signin");
		},
	});
	// Account settings: a dialog over the admin page, as on every page of an organisation (`?account=security`).
	const accountTab = $derived(parseAccountTab(page.url.searchParams.get(ACCOUNT_PARAM)));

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
	<div class="flex min-h-dvh flex-col bg-bg text-fg pad-safe">
		<AppTopBar {nav} {orgSlug} org={null} admin={false} instanceAdmin onsearch={() => palette.show()} onfeedback={() => feedback.show({})} />
		<!-- 1100px of content plus its padding; border-box, so a phone's 16px gutters stay inside the screen. -->
		<div class="mx-auto flex w-full max-w-[1164px] flex-col gap-[22px] px-[16px] pb-[60px] pt-[24px] md:px-[32px] md:pt-[36px]" data-page="admin">
			<PageHeader title="Admin" description="This instance as a whole: counts and settings, never the contents of anyone's workspaces." />
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
			<SettingsLayout {items} label="Admin">
				{@render children()}
			</SettingsLayout>
		</div>
	</div>
	<PaletteHost {palette} placeholder="Search workspaces, settings and actions" register={(rows) => hotkeys.register(rows)} />
	{#if accountTab}
		<AccountSettingsDialog user={auth.user} {appearance} tab={accountTab} ontab={(tab) => openAccount(tab)} onclose={() => closeAccount()} feedbackOpen={feedback.open} onfeedback={() => feedback.show({})} />
	{/if}
{:else}
	<AuthShell>
		<div class="flex flex-col gap-[8px]" data-page="admin-claim">
			<h1 class="m-0 text-h2 font-semibold">Admin</h1>
			{#if !admin.claim.open}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">This page is for the people who run this Yard instance. Ask one of them if you need something changed.</p>
			{:else if admin.claim.method === "button"}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">This instance has no admin yet, and it lets the first person in without a code (IGNORE_INITIAL_ADMIN). Become its admin?</p>
			{:else}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">This instance has no admin yet. Ask for a code: the server prints it to its console, so only someone who runs the server can finish.</p>
			{/if}
		</div>
		{#if admin.claim.open}
			{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
			{#if admin.claim.method === "button"}
				<Button variant="primary" size="lg" full loading={admin.busy === "claim"} onclick={() => void admin.submitClaim()}>Become admin</Button>
			{:else if !admin.codeRequested}
				<Button variant="primary" size="lg" full loading={admin.busy === "request"} onclick={() => void admin.requestCode()}>Request admin access</Button>
			{:else}
				<form class="contents" onsubmit={claim}>
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">
						Look in the API's log for <code class="font-mono text-(--text-2)">admin claim code for …</code> (for example <code class="font-mono text-(--text-2)">docker compose logs api</code>). It expires in 10 minutes.
					</p>
					<TextField label="Code from the server's console" name="admin-code" mono autofocus placeholder="0000-0000" value={admin.code} oninput={(v) => (admin.code = v)} />
					<Button variant="primary" type="submit" size="lg" full loading={admin.busy === "claim"} disabled={admin.code.trim().length < 8}>Become admin</Button>
					<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.requestCode()}>Send a new code</Button>
				</form>
			{/if}
		{/if}
	</AuthShell>
{/if}
