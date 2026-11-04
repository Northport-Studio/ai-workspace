<script lang="ts">
	/* Organization settings, Members: who is in, their roles, invitations and the email domains that may join. */
	import { takesSeat, type OrgRole } from "@yard/shared";
	import { Banner, Button, ChipListField, ConfirmDialog, Select, SettingRow, SettingsHeading, SettingsPanel, Tag, TextField, Toggle, type SelectOption } from "@yard/shared/ui";
	import { ROLE_LABEL } from "#lib/format/nav.ts";
	import type { InviteRole, OrgState } from "#lib/state/orgs.svelte.ts";
	import OneTimeLink from "../../routes/(app)/OneTimeLink.svelte";
	import { MembersSectionView } from "./members-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const org = $derived(orgState.org);
	const view = new MembersSectionView(() => orgState);
	const { roleOptions, seatLabel, setPublicLinks, isLastOwner, canChangeRole, canRemove, addDomain, removeDomain, setRole, invite, createLink, revoke, confirmRemove } = view;

	const INVITE_ROLES: SelectOption[] = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
		{ value: "viewer", label: "Viewer" },
	];
	const expiry = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
</script>

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-members">
		<SettingsHeading first title="Members" description="Admins manage runners, repos, members and storage. Members edit with a license (their own, one this organization pays for, or Enterprise); without one they read everything. Owners always edit." />

		<!-- One row per person, as in the design: name, address, role. -->
		<div class="contents" data-member-list>
			{#each orgState.members as member (member.userId)}
				<SettingRow label={member.name} description={member.email} value={orgState.isAdmin ? undefined : ROLE_LABEL[member.role]}>
					<span class="text-small text-fg-muted" data-member-seat={takesSeat(member.role) ? "editor" : "viewer"}>{seatLabel(member)}</span>
					{#if orgState.isAdmin || member.userId === view.me}
						<div class="flex items-center gap-[8px]">
							{#if canChangeRole(member)}
								<Select size="sm" label="Role for {member.name}" hideLabel value={member.role} options={roleOptions(member)} onchange={(role) => setRole(member, role as OrgRole)} />
							{:else if orgState.isAdmin}
								<span title={isLastOwner(member) ? "An organization needs at least one owner" : "Only an owner can change this role"}>
									<Select size="sm" disabled label="Role for {member.name}" hideLabel value={member.role} options={roleOptions(member)} onchange={() => {}} />
								</span>
							{/if}
							{#if member.userId === view.me}
								<span title={isLastOwner(member) ? "Transfer ownership before leaving" : undefined} class="inline-flex">
									<Button variant="ghost" size="sm" disabled={isLastOwner(member)} onclick={() => (view.removing = member)}>Leave</Button>
								</span>
							{:else if canRemove(member)}
								<Button variant="ghost" size="sm" onclick={() => (view.removing = member)}>Remove</Button>
							{/if}
						</div>
					{/if}
				</SettingRow>
			{/each}
		</div>

		{#if orgState.isAdmin}
			<SettingsHeading title="Invite people" description="Send an invite to an address, or share a link anyone can use for 7 days." />

			<SettingsPanel>
				<form class="flex items-start gap-[8px]" onsubmit={invite}>
					<TextField
						class="min-w-0 flex-1"
						type="email"
						name="invite-email"
						autocomplete="off"
						placeholder={view.domains[0] ? `name@${view.domains[0]}` : "name@company.com"}
						error={view.inviteError}
						hint={view.inviteOutside ? `@${view.inviteOutside} is not an allowed domain, so this invite will be refused.` : undefined}
						value={view.inviteEmail}
						oninput={(v) => ((view.inviteEmail = v), (view.inviteError = null))}
					/>
					<Select class="flex-none [&>button]:h-11" placeholder="Role" value={view.inviteRole} options={INVITE_ROLES} onchange={(v) => (view.inviteRole = v as InviteRole)} />
					<Button variant="primary" type="submit" size="lg" class="flex-none" loading={view.inviting === "email"} disabled={!view.inviteEmail.trim() || view.inviting !== null}>Invite</Button>
				</form>
				<div class="flex flex-wrap items-center gap-[10px]">
					<Button variant="secondary" size="sm" loading={view.inviting === "link"} disabled={view.inviting !== null} onclick={createLink}>Copy invite link</Button>
					<span class="text-small text-fg-muted">Creates a link that lets anyone join as {view.inviteRole === "admin" ? "an Admin" : view.inviteRole === "viewer" ? "a Viewer, who reads everything" : "a Member"}.{view.licensing && view.inviteRole !== "viewer" ? " Joining is free; editing here needs a license, theirs or one you pay for in Billing." : ""}</span>
				</div>
				{#if view.createdUrl}
					<OneTimeLink url={view.createdUrl} ondismiss={() => (view.createdUrl = null)} />
				{/if}
			</SettingsPanel>

			<SettingsHeading
				title="Who can join"
				description="Limit invites and invite links to addresses at your own domains. People already in {org.name} stay members either way; the list only decides who can join from now on."
			/>
			<SettingsPanel data-allowed-domains>
				<div class="flex flex-col gap-[3px]">
					<span class="text-body font-medium">Allowed email domains</span>
					<span class="text-small text-fg-muted">
						{view.domains.length === 0
							? "Anyone you invite can join, whatever their address."
							: `Only addresses at ${view.domains.map((d) => `@${d}`).join(", ")} can accept an invite or use an invite link.`}
					</span>
				</div>
				<ChipListField
					name="allowed-domains"
					label="Allowed email domains"
					items={view.domains}
					prefix="@"
					placeholder="northport.dev"
					addLabel="Add domain"
					value={view.domainDraft}
					error={view.domainError}
					busy={view.domainBusy}
					oninput={(v) => ((view.domainDraft = v), (view.domainError = null))}
					onadd={addDomain}
					onremove={removeDomain}
				/>
			</SettingsPanel>

			<SettingsHeading title="Sharing outside the organization" description="Who can edit a doc can share it with a view-only link. Anyone with the link reads the doc, without signing in." />
			<SettingsPanel data-public-doc-links>
				<div class="flex items-start gap-3">
					<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
						<span class="text-body font-medium">Allow public links to docs</span>
						<span class="text-small text-fg-muted">{org.allowPublicDocLinks ? "Docs can be shared with people outside the organization." : "No doc can be shared with a public link."}</span>
					</div>
					<Toggle checked={org.allowPublicDocLinks} label="Allow public links to docs" disabled={view.publicLinksBusy} onchange={(on) => void setPublicLinks(on)} />
				</div>
			</SettingsPanel>

			<SettingsHeading title="Pending invites" description={orgState.invites.length === 0 ? "No pending invites." : undefined} />
			{#if orgState.invites.length > 0}
				<SettingsPanel variant="list" as="ul">
					{#each orgState.invites as inv, i (inv.id)}
						<li class={["flex items-center gap-[10px] py-[8px]", i > 0 && "border-t border-line"]}>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="truncate text-body">{inv.email ?? "Invite link"}</span>
								<span class="text-small text-fg-muted">Expires {expiry.format(new Date(inv.expiresAt))}</span>
							</span>
							<Tag>{ROLE_LABEL[inv.role]}</Tag>
							<Button variant="ghost" size="sm" onclick={() => revoke(inv.id)}>Revoke</Button>
						</li>
					{/each}
				</SettingsPanel>
			{/if}
		{/if}
	</div>

	{#if view.endingLinks !== null}
		<ConfirmDialog
			tone="danger"
			title="Turn off public links to docs?"
			body={`${view.endingLinks === 1 ? "The doc shared with a public link stops" : `The ${view.endingLinks} docs shared with a public link stop`} being readable outside ${org.name} at once. Turning links on again does not bring them back.`}
			confirmLabel="Turn off"
			busy={view.publicLinksBusy}
			onconfirm={() => void setPublicLinks(false)}
			oncancel={() => (view.endingLinks = null)}
		/>
	{/if}

	{#if view.removing}
		{@const leaving = view.removing.userId === view.me}
		<ConfirmDialog
			tone="danger"
			title={leaving ? `Leave ${org.name}?` : `Remove ${view.removing.name}?`}
			body={leaving ? `You lose access to ${org.name} and its workspaces. An admin has to invite you again.` : `${view.removing.name} loses access to ${org.name} and its workspaces.`}
			confirmLabel={leaving ? "Leave" : "Remove"}
			busy={view.removeBusy}
			onconfirm={confirmRemove}
			oncancel={() => (view.removing = null)}
		/>
	{/if}
{/if}
