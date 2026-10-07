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
		<h1 class="m-0 text-balance text-[28px] font-semibold leading-[1.2] tracking-[-.02em]">{preview.invitedBy} invited you to {preview.orgName}</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3">
			You will join as {preview.role === "member" ? "a" : "an"} <span class="text-fg">{ROLE_LABEL[preview.role]}</span>{#if preview.email}. This invite was sent to <span class="break-all text-fg">{preview.email}</span>{/if}.
		</p>
	</div>

	{#if auth.status === "authed"}
		{#if invite.domainRefused}
			<div class="flex flex-col gap-[4px] rounded-[10px] border border-red-tint/30 bg-red-tint/12 px-[13px] py-[11px]" role="alert" data-invite-refused="domain">
				<span class="text-[13px] font-medium text-red-text">{auth.user?.email ?? "This address"} cannot join {preview.orgName}</span>
				<span class="text-[12.5px] leading-[1.5] text-fg-3">{invite.error} Sign in with an address at one of those domains, or ask an admin of {preview.orgName} to allow yours.</span>
			</div>
			<Button full variant="outline" onclick={switchAccount} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Use another account</Button>
		{:else}
			{#if invite.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{invite.error}</p>{/if}
			<Button full loading={invite.busy} onclick={join} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Join {preview.orgName}</Button>
			<span class="text-center text-[12px] leading-[1.5] text-fg-5">
				Signed in as <span class="break-all text-fg-3">{auth.user?.email}</span>.
				<button type="button" class="border-none bg-transparent p-0 text-[12px] text-accent-text hover:text-accent-link-hover" onclick={switchAccount}>Use another account</button>
			</span>
		{/if}
	{:else}
		<Button full href={withEmail(withNext("/signup", back), invitedEmail)} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Create an account</Button>
		<Button full variant="outline" href={withEmail(withNext("/signin", back), invitedEmail)} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Sign in</Button>
	{/if}
{:else if invite.status === "invalid"}
	<div class="flex flex-col gap-[8px]" data-page="invite-invalid">
		<h1 class="m-0 text-[28px] font-semibold leading-[1.2] tracking-[-.02em]">This invite is no longer valid</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3">It may have expired, been revoked or already been used. Ask the person who invited you for a new one.</p>
	</div>
	<Button full variant="outline" href="/" class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Back to home</Button>
{:else}
	<div class="flex flex-col gap-[8px]" data-page="invite-failed">
		<h1 class="m-0 text-[28px] font-semibold leading-[1.2] tracking-[-.02em]">We could not load this invite</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3" role="alert">{invite.error}</p>
	</div>
	<Button full variant="outline" onclick={() => invite.load(token)} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Try again</Button>
	<span class="text-center text-[12px] text-fg-5"><a href="/">Back to home</a></span>
{/if}
