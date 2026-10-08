<script lang="ts">
	import { onMount } from "svelte";
	import { Button, EmptyState, Pill, Segmented, SettingsHeading, SettingsListRow, Skeleton, TextField } from "@yard/shared/ui";
	import { admin, type AdminUser } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadUsers());
	let timer: ReturnType<typeof setTimeout> | null = null;
	const search = (value: string) => {
		admin.query = value;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void admin.loadUsers(), 250);
	};

	const isOwner = $derived(admin.claim?.isOwner ?? false);
	/** Other admins are the owner's to manage. */
	const canManage = (u: AdminUser) => isOwner || !u.isAdmin || u.id === auth.user?.id;

	async function toggle(u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean; approved?: true }, done: string) {
		if (await admin.updateUser(u.id, body)) toasts.show(done);
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<SettingsHeading first title="People" description="Everyone with an account. Only the owner makes and removes admins. Disabling someone signs them out and stops them signing in. Waiting: new accounts that asked for early access, until you let them in." />
<div class="flex flex-wrap items-end gap-[10px]">
	<Segmented
		items={[
			{ value: "all", label: "Everyone" },
			{ value: "waiting", label: "Waiting" },
		]}
		value={admin.usersView}
		onchange={(v) => admin.showUsers(v as "all" | "waiting")}
		label="Show"
	/>
	<div class="min-w-[200px] flex-1"><TextField size="sm" label="Search" placeholder="Search by name or email" value={admin.query} oninput={search} /></div>
</div>
{#if !admin.users}
	<Skeleton width={240} />
{:else if admin.users.length === 0}
	{#if admin.usersView === "waiting" && !admin.query.trim()}
		<EmptyState title="Nobody is waiting">New accounts show up here while early access is on (System).</EmptyState>
	{:else}
		<EmptyState title="Nobody matches">Try part of an email address.</EmptyState>
	{/if}
{:else}
	<div class="flex flex-col gap-[6px]" data-admin-users>
		{#each admin.users as u (u.id)}
			<div data-admin-user={u.email}>
				<SettingsListRow title="{u.name} · {u.email}" meta="{u.orgs} {u.orgs === 1 ? 'organization' : 'organizations'} · {u.sessions} signed-in {u.sessions === 1 ? 'device' : 'devices'} · joined {relativeTime(u.createdAt)}" busy={admin.busy?.endsWith(u.id) ?? false}>
					{#snippet leading()}
						{#if u.isOwner}<Pill tone="accent">owner</Pill>{:else if u.isAdmin}<Pill tone="accent">admin</Pill>{/if}
						{#if u.disabled}<Pill tone="red">disabled</Pill>{/if}
						{#if !u.approved}<Pill tone="amber">waiting</Pill>{/if}
					{/snippet}
					{#snippet actions()}
						{#if !u.approved && !u.disabled}
							<Button variant="primary" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { approved: true }, `${u.name} is in: we emailed them`)}>Approve</Button>
						{/if}
						{#if isOwner && !u.isOwner}
							<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { isAdmin: !u.isAdmin }, u.isAdmin ? `${u.name} is no longer an admin` : `${u.name} is an admin`)}>{u.isAdmin ? "Remove admin" : "Make admin"}</Button>
						{/if}
						{#if u.sessions > 0 && canManage(u)}
							<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={async () => (await admin.signOut(u.id)) && toasts.show(`${u.name} was signed out everywhere`)}>Sign out</Button>
						{/if}
						{#if !u.isOwner && u.id !== auth.user?.id && canManage(u)}
							<Button variant="ghost" size="sm" class={u.disabled ? "" : "text-danger-text"} disabled={admin.busy !== null} onclick={() => toggle(u, { disabled: !u.disabled }, u.disabled ? `${u.name} can sign in again` : `${u.name} is disabled`)}>{u.disabled ? "Enable" : "Disable"}</Button>
						{/if}
					{/snippet}
				</SettingsListRow>
			</div>
		{/each}
	</div>
{/if}
