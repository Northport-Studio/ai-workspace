import { euros, isFree, isUpgrade, limitsFit, planLabel, priceCents, type PlanId, type PlanInterval, type PlanTermsLike } from "@yard/shared";
import type { Billing as BillingDto, Plan, PlanTerms } from "@yard/shared/contract";
import type { PlanChoice } from "@yard/shared/ui";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type Billing = BillingDto;

/**
 * An organization's plan and seats (`GET /v1/orgs/{org}/billing`): Settings → Billing, the over-seats strip and the
 * "Upgrade to …" offer when an invite needs a seat there is none of. The plans to choose from come with it, from the
 * database (Admin → Plans). Methods return success and leave the reason in `error`; checkout and the portal leave the
 * page for Stripe.
 */
export class BillingState {
	billing = $state<Billing | null>(null);
	error = $state<string | null>(null);
	busy = $state<"checkout" | "portal" | "plan" | "pending" | "terms" | null>(null);

	async load(orgId: string): Promise<void> {
		try {
			this.billing = (await unwrap(api.GET("/v1/orgs/{org}/billing", { params: { path: { org: orgId } } }))) as Billing;
		} catch {
			// Billing is a detail of the org: the pages work without it.
			this.billing = null;
		}
	}

	/** One click from "Upgrade to …": checkout for a first plan, a change for an org that already pays. */
	async upgrade(orgId: string, plan: PlanId, interval: PlanInterval = "month"): Promise<boolean> {
		const paying = this.billing?.status === "active" || this.billing?.status === "past_due";
		return paying ? this.changePlan(orgId, plan, interval) : this.checkout(orgId, plan, interval);
	}

	async checkout(orgId: string, plan: PlanId, interval: PlanInterval): Promise<boolean> {
		const target = this.billing ? planOf(this.billing, plan) : null;
		if (target && isFree(target)) return this.changePlan(orgId, plan, interval);
		return this.#run("checkout", async () => {
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/billing/checkout", { params: { path: { org: orgId } }, body: { plan, interval } }));
			window.location.assign(url);
		});
	}

	portal(orgId: string): Promise<boolean> {
		return this.#run("portal", async () => {
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/billing/portal", { params: { path: { org: orgId } } }));
			window.location.assign(url);
		});
	}

	changePlan(orgId: string, plan: PlanId, interval: PlanInterval): Promise<boolean> {
		return this.#run("plan", async () => {
			this.billing = (await unwrap(api.POST("/v1/orgs/{org}/billing/plan", { params: { path: { org: orgId } }, body: { plan, interval } }))) as Billing;
		});
	}

	/** "Keep Team 5": cancels the change scheduled for the end of the period. */
	cancelPending(orgId: string): Promise<boolean> {
		return this.#run("pending", async () => {
			this.billing = (await unwrap(api.DELETE("/v1/orgs/{org}/billing/pending", { params: { path: { org: orgId } } }))) as Billing;
		});
	}

	/** "Switch to current terms": leaves the earlier terms of the plan. */
	currentTerms(orgId: string): Promise<boolean> {
		return this.#run("terms", async () => {
			this.billing = (await unwrap(api.POST("/v1/orgs/{org}/billing/current-terms", { params: { path: { org: orgId } } }))) as Billing;
		});
	}

	async #run(what: NonNullable<BillingState["busy"]>, action: () => Promise<void>): Promise<boolean> {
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

/** True for the API's answer to an invite or promotion that needs a bigger plan. */
export const isPlanRequired = (err: unknown): boolean => err instanceof ApiRequestError && err.status === 402 && err.code === "plan_required";

/** A plan by id: one people can choose, or the org's own (which may be hidden or archived). */
export function planOf(b: Billing, id: string | null | undefined): Plan | PlanTerms | null {
	if (!id) return null;
	return b.plans.find((p) => p.id === id) ?? (b.terms.id === id ? b.terms : null);
}

/** "Upgrade to Team 2 (€9.99/month) to invite more people". */
export function upgradeText(b: Billing | null, plan: PlanId | null, what = "invite more people"): string {
	const p = b ? planOf(b, plan) : null;
	return `Upgrade to ${p ? planLabel(p) : "a bigger plan"} to ${what}`;
}

/** The org's own terms with what it gets now (its limits, the better ones when grandfathered). */
const ownTerms = (b: Billing): PlanTermsLike => ({ ...b.terms, limits: b.limits });

/** Whether moving to a plan applies at once ("Upgrade now") or at the end of the paid period ("Changes on 3 Dec"). */
export function changeKind(b: Billing, id: string, interval: PlanInterval): "now" | "later" {
	const target = planOf(b, id);
	const paying = b.status === "active" || b.status === "past_due";
	if (!target || !paying) return "now";
	if (isFree(target)) return "later";
	return isUpgrade(ownTerms(b), b.interval ?? "month", target, interval) ? "now" : "later";
}

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });
/** "3 Dec". */
export const shortDate = (iso: string): string => DATE.format(new Date(iso));

/** The over-seats strip's words, or null while the org fits its plan. */
export function overSeatsText(b: Billing | null, orgName: string): { headline: string; detail: string; membersLabel: string } | null {
	if (!b?.overSeats) return null;
	const name = b.terms.name;
	const fits = planOf(b, b.fits);
	const fitsLabel = fits ? planLabel(fits) : "a bigger plan";
	const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
	// Viewers on a plan without them, and nobody else who edits: nobody is read-only who was not already.
	if (!b.limits.viewers && limitsFit(b.limits, b.seats.used)) {
		const viewers = b.viewers.length === 1 ? "1 viewer" : `${b.viewers.length} viewers`;
		return {
			headline: `${orgName} has ${viewers}, and the ${name} plan has no viewers.`,
			detail: `They can still read everything, but ${orgName} takes no invites until a plan fits; ${fitsLabel} does, and viewers are free on every team plan. Monitors keep running and alerting.`,
			membersLabel: "Remove people",
		};
	}
	const headline = `${orgName} has ${people(b.seats.used)} who can edit, and the ${name} plan includes ${b.seats.included ?? "any number"}.`;
	const others = b.editors.filter((e) => e.userId !== b.keeper?.userId).map((e) => e.name);
	const who = others.length <= 3 ? joinNames(others) : `${others.length - 1} others and ${others.at(-1)}`;
	const detail = b.readOnly
		? `Until a plan fits, only ${b.keeper?.name ?? "the owner"} can change things; you can view everything. Monitors keep running and alerting.`
		: `${who} can view but not change anything or run agents until a plan fits; ${fitsLabel} does. Monitors keep running and alerting.`;
	return { headline, detail, membersLabel: b.limits.viewers ? "Make people viewers" : "Remove people" };
}

const joinNames = (names: string[]): string => (names.length <= 1 ? (names[0] ?? "Everyone else") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** "11 people and more, no upper limit", "1 person, no viewers", "Up to 5 people". */
function seatsLine(p: Pick<Plan, "limits">): string {
	const { editorSeats, viewers } = p.limits;
	const seats = editorSeats === null ? "Any number of people" : editorSeats === 1 ? "1 person" : `Up to ${editorSeats} people`;
	return viewers ? seats : `${seats}, no viewers`;
}

/** The rows of the plan picker for an org with `editors` people who can edit and its viewers. */
export function planChoices(b: Billing, interval: PlanInterval): PlanChoice[] {
	const editors = b.seats.used;
	return b.plans.map((p) => {
		const free = isFree(p);
		const seats = seatsLine(p);
		const fits = limitsFit(p.limits, editors, b.viewers.length);
		const extra = p.limits.editorSeats === null ? 0 : Math.max(0, editors - p.limits.editorSeats) + (p.limits.viewers ? 0 : b.viewers.length);
		const current = b.plan === p.id && b.terms.version === p.version && (free || b.interval === interval);
		const buyable = free || (b.paymentsReady && p.buyable[interval]);
		return {
			id: p.id,
			name: p.name,
			description: `${seats}.${fits && editors > 1 && !free ? ` Fits your ${editors}.` : ""}`,
			price: euros(priceCents(p, interval)),
			per: free ? "" : `/ ${interval}`,
			perMonth: !free && interval === "year" ? `${euros(Math.floor(p.yearlyCents / 12))} a month` : undefined,
			current,
			tooSmall: fits ? undefined : p.limits.viewers ? `${seats}: remove ${extra} or make ${extra === 1 ? "them a viewer" : "them viewers"} first.` : `${seats}: remove ${extra === 1 ? "1 person" : `${extra} people`} first.`,
			unavailable: buyable || current ? undefined : "Payments are not set up yet",
		};
	});
}
