<script lang="ts">
	import { tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, CodeInput } from "@horus/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let code = $state("");
	/** Which action is in flight, so only its button spins. */
	let pending = $state<"verify" | "resend" | null>(null);
	let form = $state<HTMLFormElement>();

	const next = $derived(safeNext(page.url.searchParams.get("next")) ?? "/app");

	auth.clearError();

	async function verify(value: string) {
		if (auth.busy || value.length !== 6) return;
		pending = "verify";
		const ok = await auth.verify(value);
		pending = null;
		if (ok) {
			toasts.show("Email verified");
			await goto(next);
			return;
		}
		// A wrong code is retyped from the first box, not corrected digit by digit.
		code = "";
		await tick();
		form?.querySelector("input")?.focus();
	}

	async function resend() {
		if (auth.busy) return;
		pending = "resend";
		const ok = await auth.resendCode();
		pending = null;
		if (ok) {
			code = "";
			toasts.show("We sent a new code");
		}
	}
</script>

<svelte:head><title>Check your email · Horus</title></svelte:head>

<div class="flex flex-col gap-[8px]">
	<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Check your email</h1>
	<p class="m-0 text-[14px] leading-[1.5] text-fg-3">We sent a 6-digit code to <span class="break-all text-fg">{auth.user?.email}</span>.</p>
</div>

<form
	bind:this={form}
	class="contents"
	data-page="verify"
	onsubmit={(event) => {
		event.preventDefault();
		verify(code);
	}}
>
	<CodeInput value={code} error={auth.error} oninput={(v) => (code = v)} oncomplete={verify} />
	<Button type="submit" full loading={pending === "verify"} disabled={code.length !== 6 || auth.busy} class="rounded-[10px]! p-[12px]! text-[14px]! leading-[normal]!">Verify email</Button>
</form>

<div class="flex flex-wrap items-center justify-between gap-[8px]">
	<Button variant="outline" size="sm" loading={pending === "resend"} disabled={auth.busy} onclick={resend}>Resend code</Button>
	{#if !auth.verificationRequired}
		<Button variant="ghost" size="sm" href={next}>Verify later</Button>
	{/if}
</div>
