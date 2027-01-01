<script lang="ts">
	import { goto } from "$app/navigation";
	import { Button } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let pending = $state<"check" | "signout" | null>(null);

	async function check() {
		pending = "check";
		await auth.refresh();
		pending = null;
		if (auth.user && !auth.user.pendingApproval) {
			toasts.show("You're in");
			await goto("/app");
		} else toasts.show("Still waiting for access");
	}

	async function signOut() {
		pending = "signout";
		const ok = await auth.signOut();
		pending = null;
		if (ok) await goto("/signin");
	}
</script>

<svelte:head><title>Early access · Yard</title></svelte:head>

<div class="p-vstack gap-2" data-page="early-access">
	<h1>You're on the early access list</h1>
	<p class="auth-lead">
		Thanks for signing up. Yard is in early access and we let people in a few at a time. We'll email <span class="break-all text-(--text)">{auth.user?.email}</span> as soon as your account is ready.
	</p>
	<p class="auth-lead">Has a team invited you? Open their invite link: an invite gets you in straight away.</p>
</div>

<div class="p-vstack gap-2.5">
	<Button size="lg" variant="primary" full loading={pending === "check"} disabled={pending !== null} onclick={check}>Check again</Button>
	<div class="p-hstack flex-wrap justify-between gap-2">
		<Button variant="ghost" size="sm" href="/account">Account settings</Button>
		<Button variant="secondary" size="sm" loading={pending === "signout"} disabled={pending !== null} onclick={signOut}>Sign out</Button>
	</div>
</div>
