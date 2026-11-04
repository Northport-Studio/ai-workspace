import { goto } from "$app/navigation";
import { takesSeat, type OrgRole } from "@yard/shared";
import type { SelectOption } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { copyText, LAST_ORG_KEY, ROLE_LABEL } from "#lib/format/nav.ts";
import { emailDomain, MAX_EMAIL_DOMAINS } from "#lib/format/orgs.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { InviteRole, Member, OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Organization settings, Members: roles, invitations, the email domains that may join and public doc links. */
export class MembersSectionView {
	inviteEmail = $state("");
	inviteRole = $state<InviteRole>("member");
	inviting = $state<"email" | "link" | null>(null);
	inviteError = $state<string | null>(null);
	/** URL of the invite created last. The API never returns it again. */
	createdUrl = $state<string | null>(null);

	removing = $state<Member | null>(null);
	removeBusy = $state(false);

	publicLinksBusy = $state(false);
	/** Set while asking: how many links turning them off would end. */
	endingLinks = $state<number | null>(null);

	domainDraft = $state("");
	domainError = $state<string | null>(null);
	domainBusy = $state(false);

	constructor(private readonly orgState: () => OrgState) {}

	get me(): string | undefined {
		return auth.user?.id;
	}

	get #isOwner(): boolean {
		return this.orgState().org?.role === "owner";
	}

	/** Billing is on: editing needs a license (or ownership), so the list says who has one. */
	get licensing(): boolean {
		return !!this.orgState().billing.billing?.enabled;
	}

	get domains(): string[] {
		return this.orgState().org?.allowedEmailDomains ?? [];
	}

	/** An address that would be refused by the restriction, said before the invite is sent. */
	inviteOutside = $derived.by(() => {
		const at = this.inviteEmail.trim().toLowerCase().split("@")[1];
		return at && this.domains.length > 0 && !this.domains.includes(at) ? at : null;
	});

	// Only owners hand out or take away ownership.
	roleOptions = (_member: Member): SelectOption[] => [
		{ value: "owner", label: "Owner", disabled: !this.#isOwner },
		{ value: "admin", label: "Admin" },
		{ value: "member", label: "Member" },
		{ value: "viewer", label: "Viewer" },
	];

	/** "Viewer", "Owner, edits for free", "Licensed", "Read-only: no license". */
	seatLabel = (member: Member): string => {
		if (!takesSeat(member.role)) return "Viewer";
		if (!this.licensing) return "Editor";
		const p = this.orgState().billing.billing?.people.find((x) => x.userId === member.userId);
		if (member.role === "owner" && !p?.via) return "Owner, edits for free";
		return p?.licensed ? "Licensed" : "Read-only: no license";
	};

	// ── Public links to docs: on by default; turning them off ends every one, so it asks first ──
	setPublicLinks = async (on: boolean) => {
		const orgState = this.orgState();
		const org = orgState.org;
		if (!org || this.publicLinksBusy) return;
		if (!on && this.endingLinks === null) {
			const live = await unwrap(api.GET("/v1/orgs/{org}/doc-shares", { params: { path: { org: org.id } } })).then((r) => r.live).catch(() => 0);
			if (live > 0) {
				this.endingLinks = live;
				return;
			}
		}
		this.publicLinksBusy = true;
		const ok = await orgState.update({ allowPublicDocLinks: on });
		this.publicLinksBusy = false;
		this.endingLinks = null;
		toasts.show(ok ? (on ? "Docs can be shared with a public link" : "Public links to docs are off") : (orgState.error ?? "Could not save"), ok ? undefined : "error");
	};

	isLastOwner = (m: Member) => m.role === "owner" && this.orgState().ownerCount <= 1;
	/** An admin may change roles, but an owner's role only by another owner. */
	canChangeRole = (m: Member) => this.orgState().isAdmin && !this.isLastOwner(m) && (this.#isOwner || m.role !== "owner");
	/** Owners are never removed; admins only by an owner. */
	canRemove = (m: Member) => this.orgState().isAdmin && m.userId !== this.me && m.role !== "owner" && (this.#isOwner || m.role !== "admin");

	async #saveDomains(next: string[], message: string): Promise<boolean> {
		const orgState = this.orgState();
		this.domainBusy = true;
		const ok = await orgState.setAllowedDomains(next);
		this.domainBusy = false;
		if (ok) toasts.show(message);
		else this.domainError = orgState.error ?? "Could not save the domains";
		return ok;
	}

	addDomain = async (value: string) => {
		const domains = this.domains;
		const domain = emailDomain(value);
		if (!domain) {
			this.domainError = "Enter a domain like example.com, without the name in front of the @.";
			return;
		}
		if (domains.includes(domain)) {
			this.domainError = `@${domain} is already on the list.`;
			return;
		}
		if (domains.length >= MAX_EMAIL_DOMAINS) {
			this.domainError = `At most ${MAX_EMAIL_DOMAINS} domains.`;
			return;
		}
		this.domainError = null;
		if (await this.#saveDomains([...domains, domain], domains.length ? `@${domain} can join too` : `Only @${domain} addresses can join now`)) this.domainDraft = "";
	};

	removeDomain = async (domain: string) => {
		this.domainError = null;
		const rest = this.domains.filter((d) => d !== domain);
		await this.#saveDomains(rest, rest.length ? `Removed @${domain}` : "Anyone you invite can join again");
	};

	setRole = async (member: Member, role: OrgRole) => {
		const orgState = this.orgState();
		if (await orgState.setRole(member.userId, role)) {
			toasts.show(`${member.name} is now ${role === "member" ? "a" : "an"} ${ROLE_LABEL[role]}`);
			if (this.licensing && orgState.org) void orgState.billing.load(orgState.org.id);
		} else toasts.show(orgState.error ?? "Could not change the role", "error");
	};

	invite = async (event: SubmitEvent) => {
		event.preventDefault();
		const orgState = this.orgState();
		const email = this.inviteEmail.trim();
		if (!email || this.inviting) return;
		this.inviting = "email";
		this.inviteError = null;
		const created = await orgState.invite(email, this.inviteRole);
		this.inviting = null;
		if (!created) {
			this.inviteError = orgState.error;
			return;
		}
		this.inviteEmail = "";
		this.createdUrl = created.url;
		toasts.show(`Invited ${email}`);
	};

	createLink = async () => {
		const orgState = this.orgState();
		if (this.inviting) return;
		this.inviting = "link";
		this.inviteError = null;
		const created = await orgState.invite(undefined, this.inviteRole);
		this.inviting = null;
		if (!created) {
			this.inviteError = orgState.error;
			return;
		}
		this.createdUrl = created.url;
		// When the copy is refused the link is still shown below with its own Copy button.
		if (await copyText(created.url)) toasts.show("Invite link copied");
	};

	revoke = async (id: string) => {
		const orgState = this.orgState();
		if (await orgState.revokeInvite(id)) toasts.show("Invite revoked");
		else toasts.show(orgState.error ?? "Could not revoke the invite", "error");
	};

	confirmRemove = async () => {
		const orgState = this.orgState();
		const org = orgState.org;
		const member = this.removing;
		if (!member || !org || this.removeBusy) return;
		this.removeBusy = true;
		const ok = await orgState.removeMember(member.userId);
		this.removeBusy = false;
		if (!ok) {
			toasts.show(orgState.error ?? "Could not remove the member", "error");
			return;
		}
		this.removing = null;
		if (member.userId !== this.me) {
			toasts.show(`${member.name} was removed`);
			return;
		}
		// You left: this org is no longer yours to look at.
		localStorage.removeItem(LAST_ORG_KEY);
		await auth.refresh();
		toasts.show(`You left ${org.name}`);
		await goto("/app");
	};
}
