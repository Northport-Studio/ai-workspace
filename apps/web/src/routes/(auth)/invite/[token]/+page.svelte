<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Alert, Button, Spinner } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { InviteState } from "#lib/state/invite.svelte.ts";
	import { ROLE_LABEL, withEmail, withNext } from "#lib/format/nav.ts";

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
	<div class="p-hstack justify-center py-10"><Spinner size={18} /></div>
{:else if invite.status === "ready" && invite.preview}
	{@const preview = invite.preview}
	<div class="p-vstack gap-2" data-page="invite">
		<h1>{preview.invitedBy} invited you to {preview.orgName}</h1>
		<p class="auth-lead">
			You will join as {preview.role === "member" ? "a" : "an"} <span class="text-(--text)">{ROLE_LABEL[preview.role]}</span>{#if preview.email}. This invite was sent to <span class="break-all text-(--text)">{preview.email}</span>{/if}.
		</p>
	</div>

	{#if auth.status === "authed"}
		{#if invite.domainRefused}
			<Alert tone="danger" title="{auth.user?.email ?? 'This address'} cannot join {preview.orgName}" data-invite-refused="domain">
				{invite.error} Sign in with an address at one of those domains, or ask an admin of {preview.orgName} to allow yours.
			</Alert>
			<Button size="lg" full variant="secondary" onclick={switchAccount}>Use another account</Button>
		{:else}
			{#if invite.error}<Alert tone="danger" title={invite.error} />{/if}
			<Button size="lg" variant="primary" full loading={invite.busy} onclick={join}>Join {preview.orgName}</Button>
			<span class="auth-small text-center">
				Signed in as <span class="break-all">{auth.user?.email}</span>.
				<button type="button" class="auth-linkbtn" onclick={switchAccount}>Use another account</button>
			</span>
		{/if}
	{:else}
		<Button size="lg" variant="primary" full href={withEmail(withNext("/signup", back), invitedEmail)}>Create an account</Button>
		<Button size="lg" full variant="secondary" href={withEmail(withNext("/signin", back), invitedEmail)}>Sign in</Button>
	{/if}
{:else if invite.status === "invalid"}
	<!-- The expired, revoked or used invite. -->
	<div class="p-vstack gap-2" data-page="invite-invalid">
		<h1>This invite is no longer valid</h1>
		<p class="auth-lead">It may have expired, been revoked or already been used. Ask the person who invited you for a new one.</p>
	</div>
	<Button size="lg" full variant="secondary" href="/">Go to the home page</Button>
{:else}
	<div class="p-vstack gap-2" data-page="invite-failed">
		<h1>We could not load this invite</h1>
		<p class="auth-lead" role="alert">{invite.error}</p>
	</div>
	<Button size="lg" full variant="secondary" onclick={() => invite.load(token)}>Try again</Button>
	<span class="auth-small text-center"><a class="p-link" href="/">Go to the home page</a></span>
{/if}
