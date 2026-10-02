<script lang="ts">
	import { goto } from "$app/navigation";
	import { Button, Pill, SettingRow, TextField } from "@horus/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const user = $derived(auth.user);

	let name = $state(auth.user?.name ?? "");
	let current = $state("");
	let next = $state("");
	/** Which form was submitted last: its button spins and it shows `auth.error`. */
	let active = $state<"profile" | "password" | "signout" | null>(null);

	auth.clearError();

	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy || !name.trim()) return;
		active = "profile";
		if (await auth.updateProfile(name.trim())) {
			name = auth.user?.name ?? name;
			toasts.show("Profile saved");
		}
	}

	async function changePassword(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		active = "password";
		if (await auth.changePassword(current, next)) {
			current = "";
			next = "";
			toasts.show("Password changed. Other devices were signed out.");
		}
	}

	async function signOut() {
		if (auth.busy) return;
		active = "signout";
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<svelte:head><title>Account · Horus</title></svelte:head>

<div class="min-h-screen bg-bg text-fg">
	<div class="mx-auto flex max-w-[600px] flex-col gap-[14px] px-[16px] pb-[60px] pt-[24px] md:pt-[36px]" data-page="account">
		<a href="/app" class="self-start text-[13px] text-fg-3 hover:text-fg">← Back to app</a>
		<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Account</h1>

		{#if user}
			<h2 class="m-0 mt-[10px] text-[18px] font-semibold leading-[normal]">Profile</h2>
			<form class="flex flex-col gap-[14px] rounded-[12px] border border-line bg-surface-2 p-[16px]" onsubmit={saveProfile}>
				<TextField label="Name" name="name" autocomplete="name" value={name} oninput={(v) => (name = v)} />
				<TextField label="Email" type="email" name="email" autocomplete="email" disabled value={user.email} />
				<div class="-mt-[6px] flex flex-wrap items-center gap-[8px] text-[12px] text-fg-4">
					{#if user.emailVerified}
						<Pill tone="green">verified</Pill>
						<span>This address is confirmed.</span>
					{:else}
						<Pill tone="amber">unverified</Pill>
						<a href="/verify?next=%2Faccount">Verify email</a>
					{/if}
				</div>
				{#if active === "profile" && auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
				<div class="flex justify-end">
					<Button type="submit" size="sm" loading={active === "profile" && auth.busy} disabled={!name.trim() || name.trim() === user.name}>Save</Button>
				</div>
			</form>

			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Password</h2>
			<form class="flex flex-col gap-[14px] rounded-[12px] border border-line bg-surface-2 p-[16px]" onsubmit={changePassword}>
				<TextField label="Current password" type="password" name="current-password" autocomplete="current-password" value={current} oninput={(v) => (current = v)} />
				<TextField label="New password" type="password" name="new-password" autocomplete="new-password" hint="At least 10 characters" value={next} oninput={(v) => (next = v)} />
				{#if active === "password" && auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
				<div class="flex flex-wrap items-center justify-between gap-[10px]">
					<span class="text-[12px] text-fg-5">Changing your password signs out your other devices.</span>
					<Button type="submit" size="sm" loading={active === "password" && auth.busy} disabled={!current || !next}>Change password</Button>
				</div>
			</form>

			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Session</h2>
			<SettingRow label="Sign out" description="Ends the session on this device.">
				<Button variant="outline" size="sm" loading={active === "signout" && auth.busy} onclick={signOut}>Sign out</Button>
			</SettingRow>
		{/if}
	</div>
</div>
