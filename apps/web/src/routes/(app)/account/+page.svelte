<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, SettingRow, SettingsHeading, Status, TextField } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { accountSectionFromHash } from "#lib/state/settings-sections.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const user = $derived(auth.user);

	onMount(() => {
		// Older links: `/account#agents`, `/account#github`, and GitHub coming back to `/account?github=…`.
		const github = page.url.searchParams.get("github");
		if (github) return void goto(`/account/github?github=${encodeURIComponent(github)}`, { replaceState: true });
		const section = accountSectionFromHash(location.hash);
		if (section) void goto(section.path, { replaceState: true });
	});

	let name = $state(auth.user?.name ?? "");
	/** Which form was submitted last: its button spins and it shows `auth.error`. */
	let active = $state<"profile" | "signout" | null>(null);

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

	async function signOut() {
		if (auth.busy) return;
		active = "signout";
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<svelte:head><title>Profile · Account · Yard</title></svelte:head>

{#if user}
	<div class="contents" data-account-section="profile">
		<SettingsHeading first title="Profile" description="How you appear to the people you work with." />
		<form class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[16px]" onsubmit={saveProfile}>
			<TextField label="Name" name="name" autocomplete="name" value={name} oninput={(v) => (name = v)} />
			<TextField label="Email" type="email" name="email" autocomplete="email" disabled value={user.email} />
			<div class="-mt-[6px] flex flex-wrap items-center gap-[8px] text-small text-fg-muted">
				{#if user.emailVerified}
					<Status tone="ok" label="Verified" />
					<span>This address is confirmed.</span>
				{:else}
					<Status tone="warn" label="Unverified" />
					<a href="/verify?next=%2Faccount">Verify email</a>
				{/if}
			</div>
			{#if active === "profile" && auth.error}<p class="m-0 text-small text-danger-text" role="alert">{auth.error}</p>{/if}
			<div class="flex justify-end">
				<Button variant="primary" type="submit" size="sm" loading={active === "profile" && auth.busy} disabled={!name.trim() || name.trim() === user.name}>Save</Button>
			</div>
		</form>

		<SettingsHeading title="Session" />
		<SettingRow label="Sign out" description="Ends the session on this device. Password, two-step sign-in and passkeys are under Security.">
			<Button variant="secondary" size="sm" loading={active === "signout" && auth.busy} onclick={signOut}>Sign out</Button>
		</SettingRow>
	</div>
{/if}
