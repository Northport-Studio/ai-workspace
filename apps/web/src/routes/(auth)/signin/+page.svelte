<script lang="ts">
	import { onMount, tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, CodeInput, Icon, TextField } from "@yard/shared/ui";
	import { auth, type TwoFactorChallenge } from "#lib/state/auth.svelte.ts";
	import { safeNext, withNext } from "#lib/state/nav.ts";
	import { passkeysSupported } from "#lib/state/webauthn.ts";

	let email = $state("");
	let password = $state("");
	let code = $state("");
	/** The second step asks for a recovery code instead of the app's code. */
	let recovery = $state(false);
	/** Which button was pressed last, so only it spins. */
	let pending = $state<"password" | "code" | "passkey" | "github" | null>(null);
	let supported = $state(false);
	let codeForm = $state<HTMLFormElement>();

	const next = $derived(safeNext(page.url.searchParams.get("next")));
	const challenge = $derived(auth.challenge);
	const methods = $derived(challenge?.methods ?? []);
	const canTotp = $derived(methods.includes("totp"));
	const canRecovery = $derived(methods.includes("recovery"));
	const canPasskey = $derived(methods.includes("passkey") && supported);

	auth.clearError();
	auth.cancelChallenge();
	onMount(() => {
		supported = passkeysSupported();
		void auth.loadProviders();
		// GitHub comes back here when the account also needs its second step, or when the sign-in failed.
		const params = page.url.searchParams;
		const challengeId = params.get("challenge");
		if (challengeId) {
			auth.resumeChallenge(challengeId, (params.get("methods") ?? "").split(",").filter(Boolean) as TwoFactorChallenge["methods"]);
			recovery = !auth.challenge?.methods.includes("totp") && !!auth.challenge?.methods.includes("recovery");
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
		if (auth.challenge) {
			code = "";
			recovery = !auth.challenge.methods.includes("totp") && auth.challenge.methods.includes("recovery");
			await tick();
			codeForm?.querySelector("input")?.focus();
		}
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
			await tick();
			codeForm?.querySelector("input")?.focus();
		}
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

	function useRecovery(on: boolean) {
		recovery = on;
		code = "";
		auth.clearError();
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
		<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Two-step sign-in</h1>
		<p class="m-0 text-[14px] leading-[1.5] text-fg-3">
			{#if recovery}
				Enter one of the recovery codes you saved when you set up the authenticator app. Each works once.
			{:else if canTotp}
				Enter the 6-digit code from your authenticator app{#if email}{" "}for <span class="break-all text-fg">{email}</span>{/if}.
			{:else}
				Confirm it is you with your passkey.
			{/if}
		</p>
	</div>

	{#if canTotp || canRecovery}
		<form
			bind:this={codeForm}
			class="contents"
			data-page="signin-code"
			data-method={recovery ? "recovery" : "totp"}
			onsubmit={(event) => {
				event.preventDefault();
				verify(code);
			}}
		>
			{#if recovery}
				<TextField label="Recovery code" name="recovery-code" autocomplete="off" mono size="lg" inset={false} autofocus error={auth.error} value={code} oninput={(v) => (code = v)} />
			{:else}
				<CodeInput label="Code from your authenticator app" value={code} error={auth.error} oninput={(v) => (code = v)} oncomplete={verify} />
			{/if}
			<Button type="submit" full loading={pending === "code"} disabled={auth.busy || (recovery ? code.trim().length < 6 : code.length !== 6)} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Verify</Button>
		</form>
	{:else if auth.error}
		<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>
	{/if}

	{#if canPasskey}
		<Button full variant={canTotp || canRecovery ? "outline" : "primary"} loading={pending === "passkey"} disabled={auth.busy} onclick={passkey} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Use a passkey</Button>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-[8px] text-[12.5px]">
		<button type="button" class="border-none bg-transparent p-0 text-fg-4 hover:text-fg" onclick={back}>← Back</button>
		{#if canTotp && canRecovery}
			<button type="button" class="border-none bg-transparent p-0 text-accent-text hover:text-accent-link-hover" onclick={() => useRecovery(!recovery)}>
				{recovery ? "Use the authenticator app" : "Use a recovery code"}
			</button>
		{/if}
	</div>
{:else}
	<div class="flex flex-col gap-[8px]">
		<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Sign in to Yard</h1>
		<p class="m-0 text-[14px] text-fg-3">Enter the email and password for your account.</p>
	</div>

	<form class="contents" data-page="signin" onsubmit={submit}>
		<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" size="lg" inset={false} autofocus value={email} oninput={(v) => (email = v)} />
		<TextField label="Password" type="password" name="password" autocomplete="current-password" size="lg" inset={false} value={password} oninput={(v) => (password = v)} />
		{#if auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
		<Button type="submit" full loading={pending === "password"} disabled={auth.busy && pending !== "password"} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Sign in</Button>
	</form>

	{#if supported || auth.githubSignIn}
		<div class="flex items-center gap-[10px] text-[11.5px] text-fg-5" aria-hidden="true"><span class="h-px flex-1 bg-line"></span>or<span class="h-px flex-1 bg-line"></span></div>
	{/if}
	{#if auth.githubSignIn}
		<Button full variant="outline" loading={pending === "github"} disabled={auth.busy} onclick={github} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!"><Icon name="github" size={16} />Continue with GitHub</Button>
	{/if}
	{#if supported}
		<Button full variant="outline" loading={pending === "passkey"} disabled={auth.busy} onclick={passkey} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Sign in with a passkey</Button>
	{/if}

	<span class="text-center text-[12px] text-fg-5">New here? <a href={withNext("/signup", next)}>Create an account</a></span>
{/if}
