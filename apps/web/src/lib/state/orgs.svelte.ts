import { getContext, setContext } from "svelte";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { isOrgAdmin, type OrgRole } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { BillingState } from "./billing.svelte.ts";
import { errorText } from "#lib/format/nav.ts";

export type Org = components["schemas"]["Org"];
export type Member = components["schemas"]["Member"];
export type Invite = components["schemas"]["Invite"];
export type CreatedInvite = components["schemas"]["CreatedInvite"];
export type OrgPatch = components["schemas"]["UpdateOrgBody"];
export type InviteRole = "admin" | "member" | "viewer";

/** `example.com`, as the API stores an allowed email domain: lowercase, no `@`. Null when it is not one. */
export function emailDomain(value: string): string | null {
	const domain = value.trim().toLowerCase().replace(/^@/, "");
	return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? domain : null;
}

/** The most domains an organization may restrict joining to. */
export const MAX_EMAIL_DOMAINS = 20;

/**
 * One organization with its members and pending invites. Created per org
 * layout (and by the setup wizard); methods return success and leave the
 * reason in `error`.
 */
export class OrgState {
	org = $state<Org | null>(null);
	members = $state<Member[]>([]);
	invites = $state<Invite[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	/** The slug does not exist, or the caller is not a member (the API answers 404 for both). */
	notFound = $state(false);
	/** The code of the last failed action (`plan_required`: an invite or a role that needs a bigger plan). */
	errorCode = $state<string | null>(null);
	/** The plan and seats: Settings → Billing and the over-seats strip read it. */
	readonly billing = new BillingState();

	#loadSeq = 0;

	get isAdmin(): boolean {
		return isOrgAdmin(this.org?.role);
	}

	get ownerCount(): number {
		return this.members.filter((m) => m.role === "owner").length;
	}

	async load(slug: string): Promise<void> {
		const seq = ++this.#loadSeq;
		this.loading = true;
		this.error = null;
		this.notFound = false;
		try {
			const org = await unwrap(api.GET("/v1/orgs/{org}", { params: { path: { org: slug } } }));
			const [members, invites] = await Promise.all([
				unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org: org.id } } })),
				// Only admins may list invites.
				isOrgAdmin(org.role) ? unwrap(api.GET("/v1/orgs/{org}/invites", { params: { path: { org: org.id } } })) : { invites: [] },
			]);
			if (seq !== this.#loadSeq) return;
			this.org = org;
			this.members = members.members;
			this.invites = invites.invites;
			void this.billing.load(org.id);
		} catch (err) {
			if (seq !== this.#loadSeq) return;
			this.org = null;
			this.members = [];
			this.invites = [];
			if (err instanceof ApiRequestError && err.status === 404) this.notFound = true;
			else this.error = errorText(err);
		} finally {
			if (seq === this.#loadSeq) this.loading = false;
		}
	}

	async createOrg(name: string, slug?: string): Promise<Org | null> {
		this.error = null;
		try {
			const org = await unwrap(api.POST("/v1/orgs", { body: slug ? { name, slug } : { name } }));
			this.org = org;
			this.members = [];
			this.invites = [];
			return org;
		} catch (err) {
			this.error = err instanceof ApiRequestError && err.status === 409 ? "That URL is already in use" : errorText(err);
			return null;
		}
	}

	update(patch: OrgPatch): Promise<boolean> {
		return this.#run(async (org) => {
			try {
				this.org = await unwrap(api.PATCH("/v1/orgs/{org}", { params: { path: { org } }, body: patch }));
			} catch (err) {
				if (err instanceof ApiRequestError && err.code === "slug_taken") throw new ApiRequestError(409, err.code, "That URL is already in use");
				throw err;
			}
		});
	}

	/** Only addresses at these domains may join through invites and links from now on; empty lets anyone invited join. */
	setAllowedDomains(domains: string[]): Promise<boolean> {
		return this.update({ allowedEmailDomains: domains });
	}

	/** Deletes the organization. The caller navigates away afterwards. */
	remove(): Promise<boolean> {
		return this.#run(async (org) => {
			await unwrap(api.DELETE("/v1/orgs/{org}", { params: { path: { org } } }));
		});
	}

	/** Invites `email`, or creates a shareable link when it is omitted. The URL in the result is shown once. */
	async invite(email: string | undefined, role: InviteRole): Promise<CreatedInvite | null> {
		let created: CreatedInvite | null = null;
		await this.#run(async (org) => {
			created = await unwrap(api.POST("/v1/orgs/{org}/invites", { params: { path: { org } }, body: email ? { email, role } : { role } }));
			this.invites = [created.invite, ...this.invites];
		});
		return created;
	}

	revokeInvite(id: string): Promise<boolean> {
		return this.#run(async (org) => {
			await unwrap(api.DELETE("/v1/orgs/{org}/invites/{id}", { params: { path: { org, id } } }));
			this.invites = this.invites.filter((i) => i.id !== id);
		});
	}

	setRole(userId: string, role: OrgRole): Promise<boolean> {
		return this.#run(async (org) => {
			const member = await unwrap(api.PATCH("/v1/orgs/{org}/members/{userId}", { params: { path: { org, userId } }, body: { role } }));
			this.members = this.members.map((m) => (m.userId === userId ? member : m));
			// A viewer took a seat, or an editor freed one: the strip and Billing follow at once.
			void this.billing.load(org);
		});
	}

	/** Removes a member; with your own id this leaves the organization. */
	removeMember(userId: string): Promise<boolean> {
		return this.#run(async (org) => {
			await unwrap(api.DELETE("/v1/orgs/{org}/members/{userId}", { params: { path: { org, userId } } }));
			this.members = this.members.filter((m) => m.userId !== userId);
			void this.billing.load(org);
		});
	}

	/** Runs `action` with the org id (stable even when the slug changes). */
	async #run(action: (orgId: string) => Promise<void>): Promise<boolean> {
		const id = this.org?.id;
		if (!id) return false;
		this.error = null;
		this.errorCode = null;
		try {
			await action(id);
			return true;
		} catch (err) {
			this.error = errorText(err);
			this.errorCode = err instanceof ApiRequestError ? err.code : null;
			return false;
		}
	}
}

const ORG_STATE = Symbol("org-state");

/** Called by the org layout so every page under it shares one `OrgState`. */
export function setOrgState(state: OrgState): OrgState {
	return setContext(ORG_STATE, state);
}

/** The `OrgState` of the surrounding org layout. */
export function getOrgState(): OrgState {
	const state = getContext<OrgState | undefined>(ORG_STATE);
	if (!state) throw new Error("getOrgState() must be called under the org layout");
	return state;
}

/** The surrounding org layout's `OrgState`, or null outside one. */
export function findOrgState(): OrgState | null {
	return getContext<OrgState | undefined>(ORG_STATE) ?? null;
}
