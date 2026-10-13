<script lang="ts">
	/* Organization settings, Members: who is in, their roles, invitations and the email domains that may join. */
	import { goto } from "$app/navigation";
	import { smallestPlanFor, takesSeat, type OrgRole, type PlanId } from "@yard/shared";
	import { Banner, Button, ChipListField, ConfirmDialog, Select, SettingRow, SettingsHeading, SettingsPanel, Tag, TextField, type SelectOption } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { copyText, LAST_ORG_KEY, ROLE_LABEL } from "#lib/state/nav.ts";
	import { emailDomain, getOrgState, MAX_EMAIL_DOMAINS, type InviteRole, type Member } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { upgradeText } from "#lib/state/billing.svelte.ts";
	import OneTimeLink from "../../routes/(app)/OneTimeLink.svelte";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const me = $derived(auth.user?.id);
	const isOwner = $derived(org?.role === "owner");

	const billing = $derived(orgState.billing.billing);
	/** Billing is on: people who can edit take a seat, so the role switch says so. */
	const seats = $derived(!!billing?.enabled);
	/** A plan without viewers (Solo): they are free, but only a team plan has them. */
	const noViewers = $derived(!!billing?.enabled && !billing.limits.viewers);
	const viewerLabel = $derived(noViewers ? "Viewer (free, on a team plan)" : "Viewer (free)");
	const INVITE_ROLES = $derived<SelectOption[]>([
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
		{ value: "viewer", label: viewerLabel },
	]);
	// Only owners hand out or take away ownership. For a viewer, every other role takes a seat.
	const roleOptions = (member: Member): SelectOption[] => {
		const seat = seats && !takesSeat(member.role) ? ", takes a seat" : "";
		return [
			{ value: "owner", label: `Owner${seat}`, disabled: !isOwner },
			{ value: "admin", label: `Admin${seat}` },
			{ value: "member", label: `Member${seat}` },
			{ value: "viewer", label: seats && !noViewers && takesSeat(member.role) ? "Viewer (free), frees a seat" : viewerLabel },
		];
	};
	/** "Editor" counts toward the plan; "Viewer (free)" never does. */
	const seatLabel = (role: OrgRole) => (takesSeat(role) ? "Editor" : "Viewer (free)");

	/** Set when an invite or a role change needs a bigger plan (402 plan_required): the plan that fits. */
	let upgrade = $state<{ plan: PlanId | null; what: string } | null>(null);
	const upgradePlan = (): PlanId | null => (billing?.overSeats ? billing.fits : (billing?.upgradeTo ?? null));
	/** What a refused invite or role change needs: on Solo a viewer needs a team plan, anywhere else an editor needs a seat. */
	const needsPlan = (role: OrgRole | InviteRole, what: string): { plan: PlanId | null; what: string } => {
		if (role !== "viewer" || !billing || !noViewers) return { plan: upgradePlan(), what };
		const demoted = what !== "invite more people";
		return { plan: smallestPlanFor(billing.plans, billing.seats.used - (demoted ? 1 : 0), billing.viewers.length + 1)?.id ?? null, what: demoted ? "make people viewers" : "invite people who only read" };
	};
	async function startUpgrade() {
		if (!org || !upgrade?.plan) return;
		if (!(await orgState.billing.upgrade(org.id, upgrade.plan))) toasts.show(orgState.billing.error ?? "Could not open checkout", "error");
	}

	let inviteEmail = $state("");
	let inviteRole = $state<InviteRole>("member");
	let inviting = $state<"email" | "link" | null>(null);
	let inviteError = $state<string | null>(null);
	/** URL of the invite created last. The API never returns it again. */
	let createdUrl = $state<string | null>(null);

	let removing = $state<Member | null>(null);
	let removeBusy = $state(false);

	const isLastOwner = (m: Member) => m.role === "owner" && orgState.ownerCount <= 1;
	/** An admin may change roles, but an owner's role only by another owner. */
	const canChangeRole = (m: Member) => orgState.isAdmin && !isLastOwner(m) && (isOwner || m.role !== "owner");
	/** Owners are never removed; admins only by an owner. */
	const canRemove = (m: Member) => orgState.isAdmin && m.userId !== me && m.role !== "owner" && (isOwner || m.role !== "admin");

	const expiry = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

	const domains = $derived(org?.allowedEmailDomains ?? []);
	let domainDraft = $state("");
	let domainError = $state<string | null>(null);
	let domainBusy = $state(false);
	/** An address that would be refused by the restriction, said before the invite is sent. */
	const inviteOutside = $derived.by(() => {
		const at = inviteEmail.trim().toLowerCase().split("@")[1];
		return at && domains.length > 0 && !domains.includes(at) ? at : null;
	});

	async function saveDomains(next: string[], message: string): Promise<boolean> {
		domainBusy = true;
		const ok = await orgState.setAllowedDomains(next);
		domainBusy = false;
		if (ok) toasts.show(message);
		else domainError = orgState.error ?? "Could not save the domains";
		return ok;
	}

	async function addDomain(value: string) {
		const domain = emailDomain(value);
		if (!domain) {
			domainError = "Enter a domain like example.com, without the name in front of the @.";
			return;
		}
		if (domains.includes(domain)) {
			domainError = `@${domain} is already on the list.`;
			return;
		}
		if (domains.length >= MAX_EMAIL_DOMAINS) {
			domainError = `At most ${MAX_EMAIL_DOMAINS} domains.`;
			return;
		}
		domainError = null;
		if (await saveDomains([...domains, domain], domains.length ? `@${domain} can join too` : `Only @${domain} addresses can join now`)) domainDraft = "";
	}

	async function removeDomain(domain: string) {
		domainError = null;
		const rest = domains.filter((d) => d !== domain);
		await saveDomains(rest, rest.length ? `Removed @${domain}` : "Anyone you invite can join again");
	}

	async function setRole(member: Member, role: OrgRole) {
		upgrade = null;
		if (await orgState.setRole(member.userId, role)) toasts.show(`${member.name} is now ${role === "member" ? "a" : "an"} ${ROLE_LABEL[role]}`);
		else if (orgState.errorCode === "plan_required") upgrade = needsPlan(role, "make more people editors");
		else toasts.show(orgState.error ?? "Could not change the role", "error");
	}

	async function invite(event: SubmitEvent) {
		event.preventDefault();
		const email = inviteEmail.trim();
		if (!email || inviting) return;
		inviting = "email";
		inviteError = null;
		upgrade = null;
		const created = await orgState.invite(email, inviteRole);
		inviting = null;
		if (!created) {
			if (orgState.errorCode === "plan_required") upgrade = needsPlan(inviteRole, "invite more people");
			else inviteError = orgState.error;
			return;
		}
		inviteEmail = "";
		createdUrl = created.url;
		toasts.show(`Invited ${email}`);
	}

	async function createLink() {
		if (inviting) return;
		inviting = "link";
		inviteError = null;
		upgrade = null;
		const created = await orgState.invite(undefined, inviteRole);
		inviting = null;
		if (!created) {
			if (orgState.errorCode === "plan_required") upgrade = needsPlan(inviteRole, "invite more people");
			else inviteError = orgState.error;
			return;
		}
		createdUrl = created.url;
		// When the copy is refused the link is still shown below with its own Copy button.
		if (await copyText(created.url)) toasts.show("Invite link copied");
	}

	async function revoke(id: string) {
		if (await orgState.revokeInvite(id)) toasts.show("Invite revoked");
		else toasts.show(orgState.error ?? "Could not revoke the invite", "error");
	}

	async function confirmRemove() {
		const member = removing;
		if (!member || !org || removeBusy) return;
		removeBusy = true;
		const ok = await orgState.removeMember(member.userId);
		removeBusy = false;
		if (!ok) {
			toasts.show(orgState.error ?? "Could not remove the member", "error");
			return;
		}
		removing = null;
		if (member.userId !== me) {
			toasts.show(`${member.name} was removed`);
			return;
		}
		// You left: this org is no longer yours to look at.
		localStorage.removeItem(LAST_ORG_KEY);
		await auth.refresh();
		toasts.show(`You left ${org.name}`);
		await goto("/app");
	}
</script>

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-members">
		<SettingsHeading first title="Members" description="Admins manage runners, repos, members and storage. Editors take a seat on the plan; viewers read everything and are free on every team plan." />

		<!-- One row per person, as in the design: name, address, role. -->
		<div class="contents" data-member-list>
			{#each orgState.members as member (member.userId)}
				<SettingRow label={member.name} description={member.email} value={orgState.isAdmin ? undefined : ROLE_LABEL[member.role]}>
					<span class="text-small text-fg-muted" data-member-seat={takesSeat(member.role) ? "editor" : "viewer"}>{seatLabel(member.role)}</span>
					{#if orgState.isAdmin || member.userId === me}
						<div class="flex items-center gap-[8px]">
							{#if canChangeRole(member)}
								<Select size="sm" label="Role for {member.name}" hideLabel value={member.role} options={roleOptions(member)} onchange={(role) => setRole(member, role as OrgRole)} />
							{:else if orgState.isAdmin}
								<span title={isLastOwner(member) ? "An organization needs at least one owner" : "Only an owner can change this role"}>
									<Select size="sm" disabled label="Role for {member.name}" hideLabel value={member.role} options={roleOptions(member)} onchange={() => {}} />
								</span>
							{/if}
							{#if member.userId === me}
								<span title={isLastOwner(member) ? "Transfer ownership before leaving" : undefined} class="inline-flex">
									<Button variant="ghost" size="sm" disabled={isLastOwner(member)} onclick={() => (removing = member)}>Leave</Button>
								</span>
							{:else if canRemove(member)}
								<Button variant="ghost" size="sm" onclick={() => (removing = member)}>Remove</Button>
							{/if}
						</div>
					{/if}
				</SettingRow>
			{/each}
		</div>

		{#if upgrade}
			<div data-plan-required>
				<Banner tone="amber">
					{upgradeText(billing, upgrade.plan, upgrade.what)}{billing?.canManage ? "." : noViewers ? ". Ask an owner to upgrade." : ". Ask an owner to upgrade, or invite them as viewers: viewers are free."}
					{#snippet action()}
						{#if billing?.canManage}<Button variant="secondary" size="sm" loading={orgState.billing.busy !== null} onclick={startUpgrade}>Upgrade</Button>{/if}
					{/snippet}
				</Banner>
			</div>
		{/if}

		{#if orgState.isAdmin}
			<SettingsHeading title="Invite people" description="Send an invite to an address, or share a link anyone can use for 7 days." />

			<SettingsPanel>
				<form class="flex items-start gap-[8px]" onsubmit={invite}>
					<TextField
						class="min-w-0 flex-1"
						type="email"
						name="invite-email"
						autocomplete="off"
						placeholder={domains[0] ? `name@${domains[0]}` : "name@company.com"}
						error={inviteError}
						hint={inviteOutside ? `@${inviteOutside} is not an allowed domain, so this invite will be refused.` : undefined}
						value={inviteEmail}
						oninput={(v) => ((inviteEmail = v), (inviteError = null))}
					/>
					<Select class="flex-none [&>button]:h-11" placeholder="Role" value={inviteRole} options={INVITE_ROLES} onchange={(v) => (inviteRole = v as InviteRole)} />
					<Button variant="primary" type="submit" size="lg" class="flex-none" loading={inviting === "email"} disabled={!inviteEmail.trim() || inviting !== null}>Invite</Button>
				</form>
				<div class="flex flex-wrap items-center gap-[10px]">
					<Button variant="secondary" size="sm" loading={inviting === "link"} disabled={inviting !== null} onclick={createLink}>Copy invite link</Button>
					<span class="text-small text-fg-muted">Creates a link that lets anyone join as {inviteRole === "admin" ? "an Admin" : inviteRole === "viewer" ? "a Viewer, who reads everything and is free" : "a Member"}{noViewers && inviteRole === "viewer" ? " Solo is for one person, so viewers need a team plan." : ""}.{seats && inviteRole !== "viewer" ? " Each person who joins takes a seat." : ""}</span>
				</div>
				{#if createdUrl}
					<OneTimeLink url={createdUrl} ondismiss={() => (createdUrl = null)} />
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
						{domains.length === 0
							? "Anyone you invite can join, whatever their address."
							: `Only addresses at ${domains.map((d) => `@${d}`).join(", ")} can accept an invite or use an invite link.`}
					</span>
				</div>
				<ChipListField
					name="allowed-domains"
					label="Allowed email domains"
					items={domains}
					prefix="@"
					placeholder="northport.dev"
					addLabel="Add domain"
					value={domainDraft}
					error={domainError}
					busy={domainBusy}
					oninput={(v) => ((domainDraft = v), (domainError = null))}
					onadd={addDomain}
					onremove={removeDomain}
				/>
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

	{#if removing}
		{@const leaving = removing.userId === me}
		<ConfirmDialog
			tone="danger"
			title={leaving ? `Leave ${org.name}?` : `Remove ${removing.name}?`}
			body={leaving ? `You lose access to ${org.name} and its workspaces. An admin has to invite you again.` : `${removing.name} loses access to ${org.name} and its workspaces.`}
			confirmLabel={leaving ? "Leave" : "Remove"}
			busy={removeBusy}
			onconfirm={confirmRemove}
			oncancel={() => (removing = null)}
		/>
	{/if}
{/if}
