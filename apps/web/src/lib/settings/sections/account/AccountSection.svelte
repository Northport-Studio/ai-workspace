<script lang="ts">
	/* You → Account (O10): name, email, sign out. Stateless: the system is `./account.svelte.ts`. */
	import { onMount } from "svelte";
	import { Avatar, Badge, Button, TextField } from "@yard/shared/ui";
	import type { AccountSystem } from "./account.svelte.ts";

	interface Props {
		system: AccountSystem;
	}

	let { system }: Props = $props();
	const user = $derived(system.user);
	const form = $derived(system.form);

	onMount(system.mount);
</script>

{#if user}
	<div class="p-settings" data-you-section="account">
		<section class="p-setgroup" aria-labelledby="you-account">
			<div class="p-setgroup-head"><h2 id="you-account">Account</h2><span class="p-c3">Only you see this</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Avatar</span><div class="p-setting-desc">Made from your name, in your colour</div></div>
					<div class="p-setting-ctl"><Avatar name={form.draft.name || user.name} seed={user.id} size={32} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Name</span><div class="p-setting-desc">How you appear to the people you work with</div></div>
					<div class="p-setting-ctl"><TextField ariaLabel="Name" name="name" autocomplete="name" value={form.draft.name} error={form.errors.name} oninput={system.setName} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text">
						<span class="p-setting-label">Email {#if user.emailVerified}<Badge tone="success">Verified</Badge>{:else}<Badge tone="warning">Unverified</Badge>{/if}</span>
						<div class="p-setting-desc">{user.emailVerified ? "Where codes, invites and notifications go" : "Verify it to get codes and notifications"}</div>
					</div>
					<div class="p-setting-ctl">
						{#if user.emailVerified}
							<TextField ariaLabel="Email" type="email" readonly value={user.email} />
						{:else}
							<Button size="sm" href="/verify?next=%2Fsettings%2Faccount" icon="mail">Verify {user.email}</Button>
						{/if}
					</div>
				</div>
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="you-session">
			<div class="p-setgroup-head"><h2 id="you-session">Session</h2><span class="p-c3">Password, two-step sign-in and passkeys are under Security</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Sign out</span><div class="p-setting-desc">Ends the session on this device</div></div>
					<div class="p-setting-ctl"><Button size="sm" icon="log-out" loading={system.signingOut} onclick={system.signOut}>Sign out</Button></div>
				</div>
			</div>
		</section>
	</div>
{/if}
