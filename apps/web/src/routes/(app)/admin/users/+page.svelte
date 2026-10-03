<script lang="ts">
	import { onMount } from "svelte";
	import { Button, EmptyState, Pill, SettingsHeading, SettingsListRow, Skeleton, TextField } from "@yard/shared/ui";
	import { admin, type AdminUser } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadUsers());
	let timer: ReturnType<typeof setTimeout> | null = null;
	const search = (value: string) => {
		admin.query = value;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void admin.loadUsers(), 250);
	};

	async function toggle(u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean }, done: string) {
		if (await admin.updateUser(u.id, body)) toasts.show(done);
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<SettingsHeading first title="People" description="Everyone with an account. Disabling someone signs them out and stops them signing in." />
<TextField size="sm" label="Search" placeholder="Search by name or email" value={admin.query} oninput={search} />
{#if !admin.users}
	<Skeleton width={240} />
{:else if admin.users.length === 0}
	<EmptyState title="Nobody matches">Try part of an email address.</EmptyState>
{:else}
	<div class="flex flex-col gap-[6px]" data-admin-users>
		{#each admin.users as u (u.id)}
			<div data-admin-user={u.email}>
				<SettingsListRow title="{u.name} · {u.email}" meta="{u.orgs} {u.orgs === 1 ? 'organization' : 'organizations'} · {u.sessions} signed-in {u.sessions === 1 ? 'device' : 'devices'} · joined {relativeTime(u.createdAt)}" busy={admin.busy?.endsWith(u.id) ?? false}>
					{#snippet leading()}
						{#if u.isAdmin || u.adminByEnv}<Pill tone="accent">admin</Pill>{/if}
						{#if u.disabled}<Pill tone="red">disabled</Pill>{/if}
					{/snippet}
					{#snippet actions()}
						{#if !u.adminByEnv}
							<Button variant="ghost" size="xs" disabled={admin.busy !== null} onclick={() => toggle(u, { isAdmin: !u.isAdmin }, u.isAdmin ? `${u.name} is no longer an admin` : `${u.name} is an admin`)}>{u.isAdmin ? "Remove admin" : "Make admin"}</Button>
						{/if}
						{#if u.sessions > 0}
							<Button variant="ghost" size="xs" disabled={admin.busy !== null} onclick={async () => (await admin.signOut(u.id)) && toasts.show(`${u.name} was signed out everywhere`)}>Sign out</Button>
						{/if}
						<Button variant="ghost" size="xs" class={u.disabled ? "" : "text-red-text"} disabled={admin.busy !== null} onclick={() => toggle(u, { disabled: !u.disabled }, u.disabled ? `${u.name} can sign in again` : `${u.name} is disabled`)}>{u.disabled ? "Enable" : "Disable"}</Button>
					{/snippet}
				</SettingsListRow>
			</div>
		{/each}
	</div>
{/if}
