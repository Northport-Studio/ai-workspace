<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, Spinner } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { InviteState } from "#lib/state/invite.svelte.ts";
	import { ROLE_LABEL, withEmail, withNext } from "#lib/state/nav.ts";

	const invite = new InviteState();
	const token = $derived(page.params.token ?? "");
	const here = $derived(`/invite/${token}`);
	/** Where sign-in, signup and verification come back to: this page, joining on arrival. */
	const back = $derived(`${here}?accept=1`);
	/** The address the invite is bound to, prefilled in the sign-in and signup forms. */
	const invitedEmail = $derived(invite.preview?.email ?? null);
	/** Joined once on arrival from `?accept=1`; the Join button stays for anything that stops it. */
	let autoAccepted = false;
	/** The session lookup has finished, so "signed out" is not shown for a moment to someone signed in. */
	let sessionChecked = $state(false);

	$effect(() => {
		const current = token;
		// Only the token re-runs this; the calls below read state of their own.
		untrack(() => {
			invite.load(current);
			auth.ensureIfSeen().then(() => (sessionChecked = true));
		});
	});

	// Back from signup, sign-in or verification: join without another click when the account can.
	$effect(() => {
		if (autoAccepted || !sessionChecked || invite.status !== "ready" || !invite.preview) return;
		if (page.url.searchParams.get("accept") !== "1" || auth.status !== "authed" || !auth.user) return;
		const user = auth.user;
		const bound = invite.preview.email;
		if (bound && bound.toLowerCase() !== user.email.toLowerCase()) return;
		autoAccepted = true;
		untrack(() => {
			if (!user.emailVerified) void goto(withNext("/verify", back));
			else void join();
		});
	});

	async function join() {
		const slug = await invite.accept(token);
		if (!slug) return;
		await auth.refresh();
		await goto(`/${slug}`);
	}

	async function switchAccount() {
		if (await auth.signOut()) await goto(withEmail(withNext("/signin", back), invitedEmail));
	}
</script>

<svelte:head><title>{invite.preview ? `Join ${invite.preview.orgName}` : "Invite"} · Yard</title></svelte:head>

{#if invite.status === "loading" || (invite.status === "ready" && !sessionChecked)}
	<div class="flex justify-center py-[40px]"><Spinner size={18} /></div>
{:else if invite.status === "ready" && invite.preview}
	{@const preview = invite.preview}
	<div class="flex flex-col gap-[8px]" data-page="invite">
		<h1 class="m-0 text-balance text-h2 font-semibold">{preview.invitedBy} invited you to {preview.orgName}</h1>
		<p class="m-0 text-small text-fg-muted">
			You will join as {preview.role === "member" ? "a" : "an"} <span class="text-fg">{ROLE_LABEL[preview.role]}</span>{#if preview.email}. This invite was sent to <span class="break-all text-fg">{preview.email}</span>{/if}.
		</p>
	</div>

	{#if auth.status === "authed"}
		{#if invite.domainRefused}
			<div class="flex flex-col gap-[4px] rounded-panel border border-danger bg-danger-bg px-[13px] py-[11px]" role="alert" data-invite-refused="domain">
				<span class="text-small font-medium text-danger-text">{auth.user?.email ?? "This address"} cannot join {preview.orgName}</span>
				<span class="text-small text-fg-muted">{invite.error} Sign in with an address at one of those domains, or ask an admin of {preview.orgName} to allow yours.</span>
			</div>
			<Button full variant="secondary" onclick={switchAccount} class="rounded-panel! p-[12px]! text-small!!">Use another account</Button>
		{:else}
			{#if invite.error}<p class="m-0 text-small text-danger-text" role="alert">{invite.error}</p>{/if}
			<Button variant="primary" full loading={invite.busy} onclick={join} class="rounded-panel! p-[12px]! text-small!!">Join {preview.orgName}</Button>
			<span class="text-center text-small text-fg-muted">
				Signed in as <span class="break-all text-fg-muted">{auth.user?.email}</span>.
				<button type="button" class="border-none bg-transparent p-0 text-small text-accent-text hover:text-accent-hover" onclick={switchAccount}>Use another account</button>
			</span>
		{/if}
	{:else}
		<Button variant="primary" full href={withEmail(withNext("/signup", back), invitedEmail)} class="rounded-panel! p-[12px]! text-small!!">Create an account</Button>
		<Button full variant="secondary" href={withEmail(withNext("/signin", back), invitedEmail)} class="rounded-panel! p-[12px]! text-small!!">Sign in</Button>
	{/if}
{:else if invite.status === "invalid"}
	<div class="flex flex-col gap-[8px]" data-page="invite-invalid">
		<h1 class="m-0 text-h2 font-semibold">This invite is no longer valid</h1>
		<p class="m-0 text-small text-fg-muted">It may have expired, been revoked or already been used. Ask the person who invited you for a new one.</p>
	</div>
	<Button full variant="secondary" href="/" class="rounded-panel! p-[12px]! text-small!!">Back to home</Button>
{:else}
	<div class="flex flex-col gap-[8px]" data-page="invite-failed">
		<h1 class="m-0 text-h2 font-semibold">We could not load this invite</h1>
		<p class="m-0 text-small text-fg-muted" role="alert">{invite.error}</p>
	</div>
	<Button full variant="secondary" onclick={() => invite.load(token)} class="rounded-panel! p-[12px]! text-small!!">Try again</Button>
	<span class="text-center text-small text-fg-muted"><a href="/">Back to home</a></span>
{/if}
