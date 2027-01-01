<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Alert, Button, TextField } from "@yard/shared/ui";
	import { auth, type GithubSignupPending } from "#lib/state/auth.svelte.ts";
	import { safeNext, withNext } from "#lib/format/nav.ts";

	let name = $state("");
	let email = $state("");
	let password = $state("");
	let pending = $state<GithubSignupPending | null>(null);
	/** The ticket was read and is no longer valid: start over from sign-in. */
	let expired = $state(false);

	const ticket = $derived(page.url.searchParams.get("ticket") ?? "");
	const next = $derived(safeNext(page.url.searchParams.get("next")));

	auth.clearError();

	onMount(async () => {
		void auth.loadProviders();
		pending = ticket ? await auth.githubSignup(ticket) : null;
		if (!pending) {
			expired = true;
			if (!auth.error) auth.error = "This GitHub sign-up expired. Start again from the sign-in page.";
			return;
		}
		name = pending.name ?? pending.login;
		email = pending.email ?? "";
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy || !pending) return;
		if (await auth.completeGithubSignup(ticket, name.trim(), email, password)) await goto(withNext("/verify", next));
	}
</script>

<svelte:head><title>Finish signing up · Yard</title></svelte:head>

<div class="p-vstack gap-2">
	<h1>Finish signing up</h1>
	<p class="auth-lead">
		{#if pending}
			Signed in to GitHub as <span class="font-semibold text-(--text)">@{pending.login}</span>. Confirm your email and choose a password, so you can still sign in if you disconnect GitHub.{#if auth.earlyAccess && !next?.startsWith("/invite/")} Yard is in early access: we'll email you when your account is let in.{/if}
		{:else if expired}
			Sign in with GitHub again to start over.
		{:else}
			Checking your GitHub sign-in…
		{/if}
	</p>
</div>

{#if pending}
	<form class="contents" data-page="signup-github" onsubmit={submit}>
		<TextField label="Name" name="name" autocomplete="name" size="lg" inset={false} value={name} oninput={(v) => (name = v)} />
		<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" hint="We'll send a code to confirm it" size="lg" inset={false} value={email} oninput={(v) => (email = v)} />
		<TextField label="Password" type="password" name="password" autocomplete="new-password" hint="At least 10 characters" size="lg" inset={false} autofocus value={password} oninput={(v) => (password = v)} />
		{#if auth.error}<Alert tone="danger" title={auth.error} />{/if}
		<Button size="lg" variant="primary" type="submit" full loading={auth.busy}>Create account</Button>
	</form>
	<p class="auth-small text-center">By creating an account you agree to the <a class="p-link" href="/terms">Terms of Service</a> and the <a class="p-link" href="/privacy">Privacy Policy</a>.</p>
{:else if auth.error}
	<Alert tone="danger" title={auth.error} />
{/if}

<p class="auth-small text-center">Already have an account? <a class="p-link" href={withNext("/signin", next)}>Sign in</a></p>
