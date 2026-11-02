import { isFree, money, priceCents, type PlanInterval } from "@yard/shared";
import type { Billing as BillingDto, License, MyLicense, Plan } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type Billing = BillingDto;

/**
 * An organization's licensing (`GET /v1/orgs/{org}/billing`): Settings → Billing and the read-only strip. Who can
 * edit and how, the licenses the org pays for, and Enterprise. Methods return success and leave the reason in
 * `error`; checkout and the portal leave the page for Stripe.
 */
export class BillingState {
	billing = $state<Billing | null>(null);
	error = $state<string | null>(null);
	/** What is running: a checkout, the portal, or a change to one license (`license:<id>`). */
	busy = $state<string | null>(null);

	async load(orgId: string): Promise<void> {
		try {
			this.billing = (await unwrap(api.GET("/v1/orgs/{org}/billing", { params: { path: { org: orgId } } }))) as Billing;
		} catch {
			// Billing is a detail of the org: the pages work without it.
			this.billing = null;
		}
	}

	/** Enterprise for every member: Stripe's checkout. */
	checkoutEnterprise(orgId: string, interval: PlanInterval): Promise<boolean> {
		return this.#run("enterprise", async () => {
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/billing/checkout", { params: { path: { org: orgId } }, body: { interval } }));
			window.location.assign(url);
		});
	}

	/** The org pays for a member's license: Stripe's checkout. */
	payLicense(orgId: string, userId: string, interval: PlanInterval): Promise<boolean> {
		return this.#run(`pay:${userId}`, async () => {
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/billing/licenses", { params: { path: { org: orgId } }, body: { userId, interval } }));
			window.location.assign(url);
		});
	}

	/** Stop (or keep) paying for a license at the end of the paid period. */
	setLicenseEnding(orgId: string, id: string, ending: boolean): Promise<boolean> {
		return this.#run(`license:${id}`, async () => {
			const path = ending ? "/v1/orgs/{org}/billing/licenses/{id}/cancel" : "/v1/orgs/{org}/billing/licenses/{id}/resume";
			this.billing = (await unwrap(api.POST(path, { params: { path: { org: orgId, id } } }))) as Billing;
		});
	}

	portal(orgId: string): Promise<boolean> {
		return this.#run("portal", async () => {
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/billing/portal", { params: { path: { org: orgId } } }));
			window.location.assign(url);
		});
	}

	/** End Enterprise at the end of the paid period. */
	cancelEnterprise(orgId: string): Promise<boolean> {
		return this.#run("cancel", async () => {
			this.billing = (await unwrap(api.POST("/v1/orgs/{org}/billing/cancel", { params: { path: { org: orgId } } }))) as Billing;
		});
	}

	/** "Keep Enterprise": undoes the cancellation. */
	keepEnterprise(orgId: string): Promise<boolean> {
		return this.#run("keep", async () => {
			this.billing = (await unwrap(api.DELETE("/v1/orgs/{org}/billing/pending", { params: { path: { org: orgId } } }))) as Billing;
		});
	}

	/** "Switch to current terms": leaves earlier Enterprise terms. */
	currentTerms(orgId: string): Promise<boolean> {
		return this.#run("terms", async () => {
			this.billing = (await unwrap(api.POST("/v1/orgs/{org}/billing/current-terms", { params: { path: { org: orgId } } }))) as Billing;
		});
	}

	async #run(what: string, action: () => Promise<void>): Promise<boolean> {
		this.busy = what;
		this.error = null;
		try {
			await action();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

/** The caller's own licenses (`GET /v1/me/license`): Settings → Account → License. */
export class MyLicenseState {
	license = $state<MyLicense | null>(null);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	async load(): Promise<void> {
		try {
			this.license = (await unwrap(api.GET("/v1/me/license"))) as MyLicense;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	checkout(interval: PlanInterval): Promise<boolean> {
		return this.#run("checkout", async () => {
			const { url } = await unwrap(api.POST("/v1/me/license/checkout", { body: { interval } }));
			window.location.assign(url);
		});
	}

	portal(): Promise<boolean> {
		return this.#run("portal", async () => {
			const { url } = await unwrap(api.POST("/v1/me/license/portal"));
			window.location.assign(url);
		});
	}

	setEnding(id: string, ending: boolean): Promise<boolean> {
		return this.#run(`license:${id}`, async () => {
			const path = ending ? "/v1/me/licenses/{id}/cancel" : "/v1/me/licenses/{id}/resume";
			this.license = (await unwrap(api.POST(path, { params: { path: { id } } }))) as MyLicense;
		});
	}

	async #run(what: string, action: () => Promise<void>): Promise<boolean> {
		this.busy = what;
		this.error = null;
		try {
			await action();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

/** True for the API's answer to a write by someone who needs a license. */
export const isPlanRequired = (err: unknown): boolean => err instanceof ApiRequestError && err.status === 402 && err.code === "plan_required";

/** The license plan people buy (a paid plan that does not cover an org), and Enterprise (one that does). */
export const licensePlanOf = (plans: Plan[]): Plan | null => plans.find((p) => !isFree(p) && !p.limits.coversOrg) ?? null;
export const enterprisePlanOf = (plans: Plan[]): Plan | null => plans.find((p) => p.limits.coversOrg) ?? null;

/** "$19.99/month", "$199.90/year". */
export const priceText = (p: { monthlyCents: number; yearlyCents: number; currency: string }, interval: PlanInterval): string => `${money(priceCents(p, interval), p.currency)}/${interval}`;

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });
const LONG_DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
/** "3 Dec". */
export const shortDate = (iso: string): string => DATE.format(new Date(iso));
/** "3 Dec 2026". */
export const longDate = (iso: string): string => LONG_DATE.format(new Date(iso));

/** One license as a line: "Monthly, renews 3 Dec 2026", "Ends 3 Dec 2026", "Carried over from Team 5, until 3 Dec 2026". */
export function licenseLine(l: License): string {
	if (l.status === "ended") return "Ended";
	if (l.free) return l.expiresAt ? `Free, until ${longDate(l.expiresAt)}` : "Free, no end date";
	if (l.expiresAt && !l.renewsAt) return `From the organization's earlier plan, until ${longDate(l.expiresAt)}`;
	const how = l.interval === "year" ? "Yearly" : "Monthly";
	const when = l.renewsAt ? (l.cancelAtPeriodEnd ? `ends ${longDate(l.renewsAt)}` : `renews ${longDate(l.renewsAt)}`) : "";
	const paid = l.status === "past_due" ? ", payment failed, Stripe retries" : "";
	return [how, when].filter(Boolean).join(", ") + paid;
}

/** The read-only strip's words for someone without a license, or null while they can edit. */
export function readOnlyText(b: Billing | null, orgName: string): { headline: string; detail: string } | null {
	if (!b?.enabled || !b.caller.readOnly) return null;
	return {
		headline: `You can view ${orgName} but not change it.`,
		detail: `Editing needs a license, which is yours in every organization you're in; workspaces you create are yours to edit without one. Monitors keep running.`,
	};
}
