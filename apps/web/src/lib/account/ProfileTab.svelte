<script lang="ts">
	import { Button, SettingRow, SettingsHeading, Status, TextField } from "@yard/shared/ui";
	import type { User } from "#lib/state/auth.svelte.ts";
	import { ProfileTabView } from "./profile-tab.svelte.ts";

	interface Props {
		user: User | null;
	}

	let { user }: Props = $props();

	const view = new ProfileTabView();
	const { saveProfile, signOut } = view;
</script>

{#if user}
	<div class="contents" data-account-section="profile">
		<SettingsHeading first title="Profile" description="How you appear to the people you work with." />
		<form class="flex flex-col gap-[14px] rounded-(--r-3) border border-line bg-(--panel) p-[16px]" onsubmit={saveProfile}>
			<TextField label="Name" name="name" autocomplete="name" value={view.name} oninput={(v) => (view.name = v)} />
			<TextField label="Email" type="email" name="email" autocomplete="email" disabled value={user.email} />
			<div class="-mt-[6px] flex flex-wrap items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if user.emailVerified}
					<Status tone="ok" label="Verified" />
					<span>This address is confirmed.</span>
				{:else}
					<Status tone="warn" label="Unverified" />
					<a href="/verify?next=%2Faccount">Verify email</a>
				{/if}
			</div>
			{#if view.active === "profile" && view.error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</p>{/if}
			<div class="flex justify-end">
				<Button variant="primary" type="submit" size="sm" loading={view.active === "profile" && view.busy} disabled={!view.name.trim() || view.name.trim() === user.name}>Save</Button>
			</div>
		</form>

		<SettingsHeading title="Session" />
		<SettingRow label="Sign out" description="Ends the session on this device. Password, two-step sign-in and passkeys are under Security.">
			<Button variant="secondary" size="sm" loading={view.active === "signout" && view.busy} onclick={signOut}>Sign out</Button>
		</SettingRow>
	</div>
{/if}
