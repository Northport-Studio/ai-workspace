<script lang="ts">
	import { onDestroy, onMount, tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, CodeInput, Icon, TextField } from "@yard/shared/ui";
	import { auth, type PrimaryFactor, type SecondFactor, type TwoFactorChallenge } from "#lib/state/auth.svelte.ts";
	import { safeNext, withEmail, withNext } from "#lib/format/nav.ts";
	import { passkeysSupported } from "#lib/state/webauthn.ts";
	import { inDesktop } from "#lib/desktop.ts";
	import { BrowserSignIn } from "#lib/state/desktop-handoff.svelte.ts";

	/** The address an invite was sent to, when the sign-in came from one. */
	const invited = page.url.searchParams.get("email")?.trim() || null;

	let email = $state(invited ?? "");
	let password = $state("");
	let code = $state("");
	/** How the second step is being answered right now; it starts on the person's default. */
	let method = $state<SecondFactor>("totp");
	/** The challenge an email code was last sent for, so switching back and forth does not send another. */
	let emailSentFor = $state<string | null>(null);
	/** Which button was pressed last, so only it spins. */
	let pending = $state<"password" | "code" | "passkey" | "email" | "github" | null>(null);
	let supported = $state(false);
	let codeForm = $state<HTMLFormElement>();
	/** In Yard for desktop's window: signing in through the system browser, where passkeys and GitHub always work. */
	let desktop = $state(false);
	const viaBrowser = new BrowserSignIn(async () => {
		await auth.load();
		await done();
	});
	onDestroy(() => viaBrowser.stop());

	const next = $derived(safeNext(page.url.searchParams.get("next")));
	const challenge = $derived(auth.challenge);
	const methods = $derived(challenge?.methods ?? []);
	const canPasskey = $derived(methods.includes("passkey") && supported);
	/** The other ways to finish this sign-in, in the order they are offered. */
	const others = $derived((["totp", "email", "passkey", "recovery"] as const).filter((m) => m !== method && methods.includes(m) && (m !== "passkey" || supported)));
	const switchLabel: Record<SecondFactor, string> = { totp: "Use the authenticator app", email: "Email me a code", passkey: "Use a passkey", recovery: "Use a recovery code" };

	/** The default, unless it is a passkey this browser cannot use. */
	function initialMethod(c: TwoFactorChallenge): SecondFactor {
		if (c.preferred !== "passkey" || passkeysSupported()) return c.preferred;
		return (["totp", "email", "recovery"] as const).find((m) => c.methods.includes(m)) ?? "passkey";
	}

	/** Starts the second step; the API already mailed a code when email is the default. */
	async function startChallenge(c: TwoFactorChallenge) {
		code = "";
		method = initialMethod(c);
		emailSentFor = c.preferred === "email" ? c.challengeId : null;
		if (method === "email" && !emailSentFor) await sendCode();
		await focusCode();
	}

	async function focusCode() {
		await tick();
		codeForm?.querySelector("input")?.focus();
	}

	auth.clearError();
	auth.cancelChallenge();
	onMount(() => {
		supported = passkeysSupported();
		desktop = inDesktop();
		void auth.loadProviders();
		// GitHub comes back here when the account also needs its second step, or when the sign-in failed.
		const params = page.url.searchParams;
		const challengeId = params.get("challenge");
		if (challengeId) {
			auth.resumeChallenge(challengeId, (params.get("methods") ?? "").split(",").filter(Boolean) as SecondFactor[], params.get("preferred") as PrimaryFactor | null);
			if (auth.challenge) void startChallenge(auth.challenge);
		} else if (params.get("github") === "failed") {
			auth.error = "GitHub did not complete the sign-in. Try again.";
		}
	});

	async function done() {
		await goto(next ?? "/app");
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		pending = "password";
		const ok = await auth.signIn(email, password);
		pending = null;
		if (ok) return done();
		if (auth.challenge) await startChallenge(auth.challenge);
	}

	async function verify(value: string) {
		if (auth.busy) return;
		pending = "code";
		const ok = await auth.verifyTwoFactor(value);
		pending = null;
		if (ok) return done();
		// A wrong code is typed again from the start.
		if (auth.challenge) {
			code = "";
			await focusCode();
		}
	}

	async function sendCode() {
		const challengeId = auth.challenge?.challengeId;
		if (auth.busy || !challengeId) return;
		pending = "email";
		if (await auth.sendEmailCode()) emailSentFor = challengeId;
		pending = null;
	}

	async function passkey() {
		if (auth.busy) return;
		pending = "passkey";
		const ok = await auth.signInWithPasskey();
		pending = null;
		if (ok) await done();
	}

	async function github() {
		if (auth.busy) return;
		pending = "github";
		// On success the browser leaves for GitHub, so the button keeps spinning.
		if (!(await auth.signInWithGithub(next))) pending = null;
	}

	async function switchTo(next: SecondFactor) {
		method = next;
		code = "";
		auth.clearError();
		if (next === "passkey") return passkey();
		if (next === "email" && emailSentFor !== auth.challenge?.challengeId) await sendCode();
		await focusCode();
	}

	function back() {
		auth.cancelChallenge();
		password = "";
		code = "";
	}
</script>

<svelte:head><title>Sign in · Yard</title></svelte:head>

{#if challenge}
	<div class="flex flex-col gap-[8px]">
		<h1 class="m-0 text-h2 font-semibold">Two-step sign-in</h1>
		<p class="m-0 text-body text-fg-muted">
			{#if method === "recovery"}
				Enter one of the recovery codes you saved when you set up the authenticator app. Each works once.
			{:else if method === "email"}
				We sent a 6-digit code to {#if email}<span class="break-all text-fg">{email}</span>{:else}your email{/if}. It expires in 5 minutes.
			{:else if method === "totp"}
				Enter the 6-digit code from your authenticator app{#if email}{" "}for <span class="break-all text-fg">{email}</span>{/if}.
			{:else}
				Confirm it is you with your passkey.
			{/if}
		</p>
	</div>

	{#if method !== "passkey"}
		<form
			bind:this={codeForm}
			class="contents"
			data-page="signin-code"
			data-method={method}
			onsubmit={(event) => {
				event.preventDefault();
				verify(code);
			}}
		>
			{#if method === "recovery"}
				<TextField label="Recovery code" name="recovery-code" autocomplete="off" mono size="lg" inset={false} autofocus error={auth.error} value={code} oninput={(v) => (code = v)} />
			{:else}
				<CodeInput label={method === "email" ? "Code from your email" : "Code from your authenticator app"} value={code} error={auth.error} oninput={(v) => (code = v)} oncomplete={verify} />
			{/if}
			<Button size="lg" variant="primary" type="submit" full loading={pending === "code"} disabled={auth.busy || (method === "recovery" ? code.trim().length < 6 : code.length !== 6)}>Verify</Button>
		</form>
	{:else}
		{#if canPasskey}
			<Button size="lg" variant="primary" full loading={pending === "passkey"} disabled={auth.busy} onclick={passkey}>Use a passkey</Button>
		{/if}
		{#if auth.error}<p class="m-0 text-small text-danger-text" role="alert">{auth.error}</p>{/if}
	{/if}

	{#if others.length}
		<div class="flex flex-col items-start gap-[6px] text-small" data-signin-others>
			<span class="text-fg-muted">Other ways to sign in</span>
			{#each others as other (other)}
				<button type="button" class="min-h-6 border-none bg-transparent p-0 text-accent-text hover:underline disabled:opacity-60" disabled={auth.busy} onclick={() => switchTo(other)}>{switchLabel[other]}</button>
			{/each}
		</div>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-[8px] text-small">
		<button type="button" class="inline-flex min-h-6 items-center gap-1 border-none bg-transparent p-0 text-fg-muted hover:text-fg" onclick={back}><Icon name="chevron-left" size={16} />Back</button>
		{#if method === "email"}
			<button type="button" class="min-h-6 border-none bg-transparent p-0 text-accent-text hover:underline disabled:opacity-60" disabled={auth.busy} onclick={sendCode}>
				{pending === "email" ? "Sending…" : "Send a new code"}
			</button>
		{/if}
	</div>
{:else}
	<div class="flex flex-col gap-[8px]">
		<h1 class="m-0 text-h2 font-semibold">Sign in to Yard</h1>
		<p class="m-0 text-body text-fg-muted">Enter the email and password for your account.</p>
	</div>

	{#if auth.githubSignIn}
		<Button size="lg" full variant="primary" loading={pending === "github"} disabled={auth.busy} onclick={github}><Icon name="github" size={16} />Continue with GitHub</Button>
		<div class="flex items-center gap-[10px] text-small text-fg-muted" aria-hidden="true"><span class="h-px flex-1 bg-line"></span>or<span class="h-px flex-1 bg-line"></span></div>
	{/if}

	<form class="contents" data-page="signin" onsubmit={submit}>
		<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" size="lg" inset={false} autofocus value={email} oninput={(v) => (email = v)} />
		<TextField label="Password" type="password" name="password" autocomplete="current-password" size="lg" inset={false} value={password} oninput={(v) => (password = v)} />
		{#if auth.error}<p class="m-0 text-small text-danger-text" role="alert">{auth.error}</p>{/if}
		<Button size="lg" variant={auth.githubSignIn ? "secondary" : "primary"} type="submit" full loading={pending === "password"} disabled={auth.busy && pending !== "password"}>Sign in</Button>
	</form>

	{#if supported && !auth.githubSignIn}
		<div class="flex items-center gap-[10px] text-small text-fg-muted" aria-hidden="true"><span class="h-px flex-1 bg-line"></span>or<span class="h-px flex-1 bg-line"></span></div>
	{/if}
	{#if supported}
		<Button size="lg" full variant="secondary" loading={pending === "passkey"} disabled={auth.busy} onclick={passkey}>Sign in with a passkey</Button>
	{/if}

	{#if desktop}
		<div class="flex flex-col gap-[8px]" data-browser-signin>
			{#if viaBrowser.status === "waiting" && viaBrowser.code}
				<p class="m-0 text-small text-fg-muted">Finish in your browser: confirm the code <span class="font-mono text-fg" data-handoff-code>{viaBrowser.code}</span> there. This window signs in by itself.</p>
				<Button size="lg" full variant="ghost" onclick={() => viaBrowser.stop()}>Cancel</Button>
			{:else}
				<Button size="lg" full variant="secondary" loading={viaBrowser.status === "starting" || viaBrowser.status === "done"} disabled={auth.busy} onclick={() => void viaBrowser.start()}>Sign in with your browser</Button>
				<p class="m-0 text-small text-fg-muted">For a passkey or GitHub: you sign in in your usual browser and this window follows.</p>
				{#if viaBrowser.status === "denied"}<p class="m-0 text-small text-danger-text" role="alert">The sign-in was refused in the browser.</p>{/if}
				{#if viaBrowser.status === "expired"}<p class="m-0 text-small text-danger-text" role="alert">The code expired. Try again.</p>{/if}
				{#if viaBrowser.error}<p class="m-0 text-small text-danger-text" role="alert">{viaBrowser.error}</p>{/if}
			{/if}
		</div>
	{/if}

	<p class="m-0 text-center text-small text-fg-muted">New here? <a href={withEmail(withNext("/signup", next), invited)}>Create an account</a></p>
{/if}
