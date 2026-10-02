<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, TextField } from "@horus/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext, withNext } from "#lib/state/nav.ts";

	let email = $state("");
	let password = $state("");

	const next = $derived(safeNext(page.url.searchParams.get("next")));

	auth.clearError();

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		if (await auth.signIn(email, password)) await goto(next ?? "/app");
	}
</script>

<svelte:head><title>Sign in · Horus</title></svelte:head>

<div class="flex flex-col gap-[8px]">
	<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Sign in to Horus</h1>
	<p class="m-0 text-[14px] text-fg-3">Enter the email and password for your account.</p>
</div>

<form class="contents" data-page="signin" onsubmit={submit}>
	<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" size="lg" inset={false} autofocus value={email} oninput={(v) => (email = v)} />
	<TextField label="Password" type="password" name="password" autocomplete="current-password" size="lg" inset={false} value={password} oninput={(v) => (password = v)} />
	{#if auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
	<Button type="submit" full loading={auth.busy} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Sign in</Button>
</form>

<span class="text-center text-[12px] text-fg-5">New here? <a href={withNext("/signup", next)}>Create an account</a></span>
