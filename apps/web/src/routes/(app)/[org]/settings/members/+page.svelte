<script lang="ts">
	import { goto } from "$app/navigation";
	import type { OrgRole } from "@yard/shared";
	import { Button, ChipListField, ConfirmDialog, Pill, Select, SettingRow, SettingsHeading, TextField, type SelectOption } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { copyText, LAST_ORG_KEY, ROLE_LABEL } from "#lib/state/nav.ts";
	import { emailDomain, getOrgState, MAX_EMAIL_DOMAINS, type InviteRole, type Member } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import OneTimeLink from "../../../OneTimeLink.svelte";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const me = $derived(auth.user?.id);
	const isOwner = $derived(org?.role === "owner");

	const INVITE_ROLES: SelectOption[] = [
		{ value: "member", label: "Member" },
		{ value: "admin", label: "Admin" },
	];
	// Only owners hand out or take away ownership.
	const roleOptions = $derived<SelectOption[]>([
		{ value: "owner", label: "Owner", disabled: !isOwner },
		{ value: "admin", label: "Admin" },
		{ value: "member", label: "Member" },
	]);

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
		if (await orgState.setRole(member.userId, role)) toasts.show(`${member.name} is now ${role === "member" ? "a" : "an"} ${ROLE_LABEL[role]}`);
		else toasts.show(orgState.error ?? "Could not change the role", "error");
	}

	async function invite(event: SubmitEvent) {
		event.preventDefault();
		const email = inviteEmail.trim();
		if (!email || inviting) return;
		inviting = "email";
		inviteError = null;
		const created = await orgState.invite(email, inviteRole);
		inviting = null;
		if (!created) {
			inviteError = orgState.error;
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
		const created = await orgState.invite(undefined, inviteRole);
		inviting = null;
		if (!created) {
			inviteError = orgState.error;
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

<svelte:head><title>Members · Settings · {org?.name ?? "Yard"}</title></svelte:head>

{#if org}
	<div class="contents" data-page="settings-members">
		<h2 class="m-0 text-[18px] font-semibold leading-[normal]">Members</h2>
		<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Admins manage runners, repos, members and storage.</p>

		<!-- One row per person, as in the design: name, address, role. -->
		<div class="contents" data-member-list>
			{#each orgState.members as member (member.userId)}
				<SettingRow label={member.name} description={member.email} value={orgState.isAdmin ? undefined : ROLE_LABEL[member.role]}>
					{#if orgState.isAdmin || member.userId === me}
						<div class="flex items-center gap-[8px]">
							{#if canChangeRole(member)}
								<Select size="sm" label="Role for {member.name}" hideLabel value={member.role} options={roleOptions} onchange={(role) => setRole(member, role as OrgRole)} />
							{:else if orgState.isAdmin}
								<span title={isLastOwner(member) ? "An organization needs at least one owner" : "Only an owner can change this role"}>
									<Select size="sm" disabled label="Role for {member.name}" hideLabel value={member.role} options={roleOptions} onchange={() => {}} />
								</span>
							{/if}
							{#if member.userId === me}
								<span title={isLastOwner(member) ? "Transfer ownership before leaving" : undefined} class="inline-flex">
									<Button variant="ghost" size="xs" disabled={isLastOwner(member)} onclick={() => (removing = member)}>Leave</Button>
								</span>
							{:else if canRemove(member)}
								<Button variant="ghost" size="xs" onclick={() => (removing = member)}>Remove</Button>
							{/if}
						</div>
					{/if}
				</SettingRow>
			{/each}
		</div>

		{#if orgState.isAdmin}
			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Invite people</h2>
			<p class="m-0 -mt-[6px] text-[13px] leading-[1.5] text-fg-3">Send an invite to an address, or share a link anyone can use for 7 days.</p>

			<div class="flex flex-col gap-[12px] rounded-[12px] border border-line bg-surface-2 p-[14px]">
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
					<Select class="flex-none [&>button]:h-[45px]" placeholder="Role" value={inviteRole} options={INVITE_ROLES} onchange={(v) => (inviteRole = v as InviteRole)} />
					<Button type="submit" class="h-[45px] flex-none" loading={inviting === "email"} disabled={!inviteEmail.trim() || inviting !== null}>Invite</Button>
				</form>
				<div class="flex flex-wrap items-center gap-[10px]">
					<Button variant="outline" size="sm" loading={inviting === "link"} disabled={inviting !== null} onclick={createLink}>Copy invite link</Button>
					<span class="text-[12px] text-fg-5">Creates a link that lets anyone join as {inviteRole === "admin" ? "an Admin" : "a Member"}.</span>
				</div>
				{#if createdUrl}
					<OneTimeLink url={createdUrl} ondismiss={() => (createdUrl = null)} />
				{/if}
			</div>

			<SettingsHeading
				title="Who can join"
				description="Limit invites and invite links to addresses at your own domains. People already in {org.name} stay members either way; the list only decides who can join from now on."
			/>
			<div class="flex flex-col gap-[12px] rounded-[12px] border border-line bg-surface-2 p-[14px]" data-allowed-domains>
				<div class="flex flex-col gap-[3px]">
					<span class="text-[14px] font-medium">Allowed email domains</span>
					<span class="text-[12px] leading-[1.5] text-fg-4">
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
			</div>

			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Pending invites</h2>
			{#if orgState.invites.length === 0}
				<p class="m-0 -mt-[6px] text-[13px] text-fg-4">No pending invites.</p>
			{:else}
				<ul class="m-0 flex list-none flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[4px]">
					{#each orgState.invites as inv, i (inv.id)}
						<li class={["flex items-center gap-[10px] py-[8px]", i > 0 && "border-t border-line-dim"]}>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="truncate text-[13px]">{inv.email ?? "Invite link"}</span>
								<span class="text-[11.5px] text-fg-4">Expires {expiry.format(new Date(inv.expiresAt))}</span>
							</span>
							<Pill>{ROLE_LABEL[inv.role]}</Pill>
							<Button variant="ghost" size="xs" onclick={() => revoke(inv.id)}>Revoke</Button>
						</li>
					{/each}
				</ul>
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
