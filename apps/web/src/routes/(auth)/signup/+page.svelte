<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Alert, Button, TextField } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext, withEmail, withNext } from "#lib/format/nav.ts";

	/** The address an invite was sent to, when the signup came from one. */
	const invited = page.url.searchParams.get("email")?.trim() || null;

	let name = $state("");
	let email = $state(invited ?? "");
	let password = $state("");

	const next = $derived(safeNext(page.url.searchParams.get("next")));
	/** Coming from an organization invite: accepting it lets the account in, so it never waits for early access. */
	const fromInvite = $derived(!!next?.startsWith("/invite/"));
	const earlyAccess = $derived(auth.earlyAccess && !fromInvite);

	auth.clearError();
	onMount(() => auth.loadProviders());

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		if (await auth.signUp(name.trim(), email, password)) await goto(withNext("/verify", next));
	}
</script>

<svelte:head><title>{earlyAccess ? "Join early access" : "Create an account"} · Yard</title></svelte:head>

<div class="p-vstack min-h-16 gap-2" data-early-access={earlyAccess ? "" : undefined}>
	{#if !auth.providersLoaded && !fromInvite}
		<!-- Until the API says whether this is early access, show neither heading. -->
	{:else if earlyAccess}
		<h1>Join early access</h1>
		<p class="auth-lead">Yard is in early access. Create your account and confirm your email; we let people in a few at a time and email you when you're in.</p>
	{:else}
		<h1>Create your account</h1>
		<p class="auth-lead">Start a workspace, or join the team that invited you.</p>
	{/if}
	{#if invited}<p class="auth-lead" data-invited-email>This invite was sent to <span class="break-all text-(--text)">{invited}</span>.</p>{/if}
</div>

<form class="contents" data-page="signup" onsubmit={submit}>
	<TextField label="Name" name="name" autocomplete="name" placeholder="Alex Kim" size="lg" inset={false} autofocus value={name} oninput={(v) => (name = v)} />
	<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" size="lg" inset={false} value={email} oninput={(v) => (email = v)} />
	<TextField label="Password" type="password" name="password" autocomplete="new-password" hint="At least 10 characters" size="lg" inset={false} value={password} oninput={(v) => (password = v)} />
	{#if auth.error}<Alert tone="danger" title={auth.error} />{/if}
	<Button size="lg" variant="primary" type="submit" full loading={auth.busy}>{earlyAccess ? "Join early access" : "Create account"}</Button>
</form>

<p class="auth-small text-center">By creating an account you agree to the <a class="p-link" href="/terms">Terms of Service</a> and the <a class="p-link" href="/privacy">Privacy Policy</a>.</p>
<p class="auth-small text-center">Already have an account? <a class="p-link" href={withEmail(withNext("/signin", next), invited)}>Sign in</a></p>
