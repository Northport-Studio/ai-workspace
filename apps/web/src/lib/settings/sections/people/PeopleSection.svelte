<script lang="ts">
	/* Org → People (O16): members, guests and invites. Stateless: the system is `./people.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Avatar, Badge, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, Select, Skeleton, TabBar, TextField } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { hasProjectRoles, INVITE_ROLES, projectsToAdd, ROLE_OPTIONS, type PeopleSystem, type PeopleTab } from "./people.svelte.ts";
	import ProjectRolesDialog from "./ProjectRolesDialog.svelte";
	import { leaveBody } from "./leave.svelte.ts";

	interface Props {
		system: PeopleSystem;
	}

	let { system }: Props = $props();

	const tabs = $derived([
		{ value: "members", label: "Members", icon: "users" as const, count: system.seats },
		{ value: "guests", label: "Guests", icon: "user-lock" as const, count: system.guests },
		...(system.isAdmin ? [{ value: "invites", label: "Invites", icon: "mail" as const, count: system.invites.length }] : []),
	]);
	const roleLabel = (role: string) => ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;

	onMount(system.mount);
</script>

<div class="p-settings" data-org-section="people">
	<div class="pp-bar">
		<TabBar label="People" items={tabs} value={system.tab} onchange={(v) => (system.tab = v as PeopleTab)} />
		<div class="pp-tools">
			{#if system.tab !== "invites"}<TextField size="sm" ariaLabel="Find people" placeholder="Find people" icon="search" value={system.query} oninput={(v) => (system.query = v)} />{/if}
			{#if system.isAdmin}<Button size="sm" variant="primary" icon="user-plus" onclick={() => system.openInvite()}>{system.tab === "guests" ? "Invite guest" : "Invite"}</Button>{/if}
		</div>
	</div>

	{#if system.error}
		<Alert tone="danger" title="People did not load">{system.error}</Alert>
	{:else if !system.loaded}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={240} /></div></div></section>
	{:else if system.tab === "invites"}
		<section class="p-setgroup" aria-labelledby="pp-invites">
			<div class="p-setgroup-head"><h2 id="pp-invites">Open invites</h2><span class="p-c3">{system.invites.length}</span></div>
			<div class="p-setgroup-body">
				{#if system.invites.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No open invites</span><div class="p-setting-desc">Invite by email, or make a link anyone can join with</div></div></div>
				{/if}
				{#each system.invites as invite (invite.id)}
					<div class="p-setting" data-invite={invite.email ?? "link"}>
						<div class="p-setting-text">
							<span class="p-setting-label pp-name">{invite.email ?? "Invite link"} <Badge tone="outline">{roleLabel(invite.role)}</Badge></span>
							<div class="p-setting-desc">
								Sent by {invite.invitedBy} {relativeTime(invite.createdAt)}, expires {relativeTime(invite.expiresAt)}{invite.maxUses ? `, used ${invite.uses} of ${invite.maxUses}` : ""}
							</div>
						</div>
						<div class="p-setting-ctl">
							{#if invite.email}<Button size="sm" variant="ghost" loading={system.busy === `resend:${invite.id}`} disabled={!!system.busy} onclick={() => system.resend(invite)}>Resend</Button>{/if}
							<Button size="sm" variant="danger-ghost" loading={system.busy === `revoke:${invite.id}`} disabled={!!system.busy} onclick={() => system.revoke(invite)}>Revoke</Button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{:else}
		<section class="p-setgroup" aria-labelledby="pp-people">
			<div class="p-setgroup-head">
				<h2 id="pp-people">{system.tab === "guests" ? "Guests" : "Members"}</h2>
				<span class="p-c3">{system.tab === "guests" ? "Guests see only the projects they are given, and take no seat" : `${system.seats} ${system.seats === 1 ? "seat" : "seats"} used`}</span>
			</div>
			<div class="p-setgroup-body">
				{#if system.shown.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">{system.query ? "Nobody matches" : system.tab === "guests" ? "No guests yet" : "Nobody here yet"}</span></div></div>
				{/if}
				{#each system.shown as person (person.userId)}
					<div class="p-setting" data-person={person.email}>
						<div class="p-setting-text pp-person">
							<Avatar name={person.name} seed={person.userId} size={28} />
							<span class="pp-who">
								<span class="pp-name">{person.name}{#if person.userId === system.me}<Badge tone="outline">You</Badge>{/if}</span>
								<span class="p-c3">
									{person.email} · {person.lastActiveAt ? `active ${relativeTime(person.lastActiveAt)}` : "not seen yet"}{#if person.projects.length} · {person.projects.map((p) => p.name).join(", ")}{/if}
								</span>
								{#if person.userId === system.me && system.leaveReason}<span class="p-c3" data-leave-reason="">{system.leaveReason}</span>{/if}
							</span>
						</div>
						<div class="p-setting-ctl">
							{#if system.isAdmin && hasProjectRoles(person)}
								<Button size="sm" variant="ghost" disabled={!!system.busy} onclick={() => system.openRoles(person)} data-person-projects={person.email}>Projects…</Button>
							{/if}
							{#if system.isAdmin && person.userId !== system.me}
								<Select size="sm" label={`Role of ${person.name}`} hideLabel value={person.role} options={system.roleOptions(person)} disabled={!!system.busy} onchange={(v) => system.setRole(person, v)} />
								<Button size="sm" variant="danger-ghost" disabled={!!system.busy || person.role === "owner"} onclick={() => (system.removing = person)}>Remove</Button>
							{:else}
								<Badge tone={person.role === "owner" ? "accent" : "neutral"}>{roleLabel(person.role)}</Badge>
							{/if}
							{#if person.userId === system.me}
								<Button size="sm" variant="danger-ghost" disabled={!!system.busy || !!system.leaveReason} title={system.leaveReason ?? undefined} onclick={system.leave.ask} data-leave-org="">Leave…</Button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if system.isAdmin && system.loaded && system.tab === "invites"}
		<section class="p-setgroup" aria-labelledby="pp-domains">
			<div class="p-setgroup-head"><h2 id="pp-domains">Who may join</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting" data-allowed-domains>
					<div class="p-setting-text">
						<span class="p-setting-label">Email domains</span>
						<div class="p-setting-desc">{system.domains.length ? `Only addresses at ${system.domains.join(", ")} may join, by invite or link` : "Anyone invited may join"}</div>
					</div>
					<div class="p-setting-ctl">
						{#if system.domainsDraft === null}
							<Button size="sm" onclick={() => (system.domainsDraft = system.domains.join(", "))}>{system.domains.length ? "Change" : "Limit"}</Button>
						{:else}
							<TextField size="sm" ariaLabel="Email domains, comma separated" mono autofocus value={system.domainsDraft} oninput={(v) => (system.domainsDraft = v)} onenter={() => void system.saveDomains()} />
							<Button size="sm" variant="ghost" onclick={() => (system.domainsDraft = null)}>Cancel</Button>
							<Button size="sm" variant="primary" loading={system.busy === "domains"} onclick={system.saveDomains}>Save</Button>
						{/if}
					</div>
				</div>
			</div>
		</section>
	{/if}
</div>

{#if system.inviting}
	{@const draft = system.inviting}
	<Modal width={480} label="Invite people" onclose={() => (system.inviting = null)}>
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void system.sendInvite();
			}}
		>
			<DialogHeader title={draft.role === "guest" ? "Invite a guest" : "Invite people"} description={draft.role === "guest" ? "A guest sees only the project you give them, and takes no seat." : "Leave the email empty to make a link anyone with it can join through."} />
			<DialogBody>
				<div class="pp-form">
					{#if draft.url}
						<TextField label="Invite link (shown once)" mono readonly value={draft.url} />
						<Button size="sm" icon="link" onclick={() => draft.url && system.copyLink(draft.url)}>Copy link</Button>
					{:else}
						<TextField label="Email" type="email" autofocus autocomplete="off" value={draft.email} error={system.inviteError} hint={draft.role === "guest" ? "Guests are invited by email" : undefined} oninput={(v) => (draft.email = v)} />
						<Select label="Role" full value={draft.role} options={INVITE_ROLES} onchange={(v) => (draft.role = v as typeof draft.role)} />
						<Select
							label={draft.role === "guest" ? "Project" : "Start in project (optional)"}
							full
							placeholder="Pick a project"
							value={draft.workspaceId}
							options={[...(draft.role === "guest" ? [] : [{ value: "", label: "No project" }]), ...system.projects]}
							onchange={(v) => (draft.workspaceId = v)}
						/>
						{#if draft.workspaceId}
							<Select label="On that project" full value={draft.workspaceRole} options={[{ value: "editor", label: "Editor" }, { value: "viewer", label: "Viewer" }]} onchange={(v) => (draft.workspaceRole = v as "editor" | "viewer")} />
						{/if}
					{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (system.inviting = null)}>{draft.url ? "Done" : "Cancel"}</Button>
				{#if !draft.url}<Button variant="primary" type="submit" size="sm" loading={system.busy === "invite"} disabled={!system.canSendInvite}>{draft.email.trim() ? "Send invite" : "Make link"}</Button>{/if}
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if system.rolesPerson}
	{@const person = system.rolesPerson}
	<ProjectRolesDialog
		{person}
		toAdd={projectsToAdd(person, system.projects)}
		addTo={system.addTo}
		busy={system.busy}
		onrole={(id, choice) => void system.setProjectRole(person, id, choice)}
		onpick={(id) => (system.addTo = id)}
		onclose={system.closeRoles}
	/>
{/if}

{#if system.leave.open && system.orgState.org}
	<ConfirmDialog
		tone="danger"
		title={`Leave ${system.orgState.org.name}?`}
		body={system.leave.error ?? leaveBody(system.orgState.org.name, system.orgState.org.role)}
		confirmLabel="Leave"
		busy={system.leave.busy}
		onconfirm={system.leave.confirm}
		oncancel={system.leave.cancel}
		data-leave-confirm=""
	/>
{/if}

{#if system.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${system.removing.name}?`}
		body="They lose access to every project in the organization. Their chats and work stay."
		confirmLabel="Remove"
		busy={system.busy === `remove:${system.removing.userId}`}
		onconfirm={system.confirmRemove}
		oncancel={() => (system.removing = null)}
	/>
{/if}

<style>
	.pp-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.pp-tools {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		max-width: 100%;
	}
	.pp-tools > :global(:first-child:not(:last-child)) {
		flex: 1 1 auto;
		min-width: 0;
	}
	.pp-person {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 10px;
	}
	.pp-who {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.pp-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.pp-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
</style>
