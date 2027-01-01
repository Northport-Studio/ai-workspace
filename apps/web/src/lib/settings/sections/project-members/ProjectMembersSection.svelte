<script lang="ts">
	/* Project → Members: who can open the project and their role, and adding someone. Stateless: the system is `./project-members.svelte.ts`. */
	import { Alert, Avatar, Badge, Button, Select, Skeleton, TextField } from "@yard/shared/ui";
	import type { SectionContext } from "../../registry.ts";
	import { ADD_ROLES, ORG_ACCESS_LABEL, ROLE_LABEL, canChangeGrant, grantOptions, grantValue, type ProjectMembersSystem } from "./project-members.svelte.ts";

	interface Props {
		system: ProjectMembersSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	$effect(() => system.useProject(ctx.project));

	const share = $derived(system.share?.share ?? null);
	const name = $derived(system.project?.name ?? "the project");
</script>

<div class="p-settings" data-project-section="members">
	{#if system.error}
		<Alert tone="danger" title="Members did not load">{system.error}</Alert>
	{:else if system.loading || !share}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={260} /></div><div class="p-setting wide"><Skeleton width={200} /></div></div></section>
	{:else}
		<section class="p-setgroup" aria-labelledby="pm-members">
			<div class="p-setgroup-head">
				<h2 id="pm-members">Members</h2>
				<span class="p-c3">{system.people.length} {system.people.length === 1 ? "person has" : "people have"} access</span>
				<span class="p-ml-auto"><Button size="sm" variant="ghost" href={`/${ctx.org}/settings/members`}>Org people</Button></span>
			</div>
			<div class="p-setgroup-body" data-access-members>
				<div class="p-setting" data-access-org>
					<div class="p-setting-text"><span class="p-setting-label">Anyone in {share.orgName}</span><div class="p-setting-desc">What every member of the organization gets here. Org owners and admins always have full access.</div></div>
					<div class="p-setting-ctl"><Badge tone="outline">{ORG_ACCESS_LABEL[share.orgAccess]}</Badge></div>
				</div>
				{#each system.people as member (member.userId)}
					<div class="p-setting" data-member={member.email}>
						<div class="p-setting-text pm-person">
							<Avatar name={member.name} seed={member.userId} size={28} />
							<span class="pm-who">
								<span class="pm-name"><span class="pm-text">{member.name}</span>{#if member.userId === system.me}<Badge tone="outline">You</Badge>{/if}</span>
								<span class="p-c3 pm-text">{member.email}{#if !member.explicit} · from the organization{/if}{#if member.orgRole === "owner" || member.orgRole === "admin"} · org {member.orgRole}{/if}</span>
							</span>
						</div>
						<div class="p-setting-ctl">
							{#if system.canManage && canChangeGrant(member)}
								<Select size="sm" label={`Role of ${member.name} on this project`} hideLabel value={grantValue(member)} options={grantOptions(share.orgAccess)} disabled={system.busy !== null} onchange={(v) => void system.setRole(member, v as "editor" | "viewer" | "none")} />
							{:else}
								<Badge tone={member.role === "owner" ? "accent" : "neutral"}>{ROLE_LABEL[member.role!]}</Badge>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>

		{#if system.canManage}
			<section class="p-setgroup" aria-labelledby="pm-add">
				<div class="p-setgroup-head"><h2 id="pm-add">Add someone</h2><span class="p-c3">Someone not in the organization yet gets an invite link</span></div>
				<div class="p-setgroup-body">
					<form
						class="p-setting pm-add"
						data-add-member
						onsubmit={(event) => {
							event.preventDefault();
							void system.add();
						}}
					>
						<div class="pm-field">
							<TextField size="sm" type="email" ariaLabel={`Email of someone to add to ${name}`} placeholder="name@studio.com" autocomplete="off" value={system.email} error={system.emailError ?? system.addError} oninput={(v) => (system.email = v)} />
						</div>
						<div class="p-setting-ctl">
							<Select size="sm" label="Role" hideLabel value={system.role} options={ADD_ROLES} onchange={(v) => (system.role = v as "editor" | "viewer")} />
							<Button size="sm" variant="primary" type="submit" icon="plus" loading={system.share?.inviting} disabled={!system.email.trim() || !!system.emailError}>Add</Button>
						</div>
					</form>
					{#if system.share?.inviteUrl}
						<div class="p-setting" data-invite-link>
							<div class="p-setting-text"><span class="p-setting-label">Invite link</span><div class="p-setting-desc pm-text">{system.share.inviteUrl}</div></div>
							<div class="p-setting-ctl"><Button size="sm" icon="copy" onclick={() => void system.copyInvite()}>Copy</Button></div>
						</div>
					{/if}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.pm-person {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.pm-who {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.pm-name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.pm-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.pm-add {
		flex-wrap: wrap;
	}
	.pm-field {
		flex: 1 1 220px;
		min-width: 0;
	}
</style>
