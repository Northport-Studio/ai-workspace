<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, TextField } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext, withNext } from "#lib/state/nav.ts";

	let name = $state("");
	let email = $state("");
	let password = $state("");

	const next = $derived(safeNext(page.url.searchParams.get("next")));

	auth.clearError();

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		if (await auth.signUp(name.trim(), email, password)) await goto(next ?? "/verify");
	}
</script>

<svelte:head><title>Create an account · Yard</title></svelte:head>

<div class="flex flex-col gap-[8px]">
	<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Create your account</h1>
	<p class="m-0 text-[14px] text-fg-3">Start a workspace, or join the team that invited you.</p>
</div>

<form class="contents" data-page="signup" onsubmit={submit}>
	<TextField label="Name" name="name" autocomplete="name" placeholder="Alex Kim" size="lg" inset={false} autofocus value={name} oninput={(v) => (name = v)} />
	<TextField label="Email" type="email" name="email" autocomplete="email" placeholder="you@company.com" size="lg" inset={false} value={email} oninput={(v) => (email = v)} />
	<TextField label="Password" type="password" name="password" autocomplete="new-password" hint="At least 10 characters" size="lg" inset={false} value={password} oninput={(v) => (password = v)} />
	{#if auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
	<Button type="submit" full loading={auth.busy} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Create account</Button>
</form>

<span class="text-center text-[12px] leading-[1.5] text-fg-5">By creating an account you agree to the <a href="/terms">Terms of Service</a> and the <a href="/privacy">Privacy Policy</a>.</span>
<span class="text-center text-[12px] text-fg-5">Already have an account? <a href={withNext("/signin", next)}>Sign in</a></span>
