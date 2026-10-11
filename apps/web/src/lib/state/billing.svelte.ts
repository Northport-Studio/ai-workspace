import { euros, planById, planFits, planLabel, PLANS, priceCents, type PlanId, type PlanInterval } from "@yard/shared";
import type { components } from "@yard/shared/client";
import type { PlanChoice } from "@yard/shared/ui";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type Billing = components["schemas"]["Billing"];

/**
 * An organization's plan and seats (`GET /v1/orgs/{org}/billing`): Settings → Billing, the over-seats strip and the
 * "Upgrade to …" offer when an invite needs a seat there is none of. Methods return success and leave the reason in
 * `error`; checkout and the portal leave the page for Stripe.
 */
export class BillingState {
	billing = $state<Billing | null>(null);
	error = $state<string | null>(null);
	busy = $state<"checkout" | "portal" | "plan" | null>(null);

	async load(orgId: string): Promise<void> {
		try {
			this.billing = await unwrap(api.GET("/v1/orgs/{org}/billing", { params: { path: { org: orgId } } }));
		} catch {
			// Billing is a detail of the org: the pages work without it.
			this.billing = null;
		}
	}

	/** One click from "Upgrade to …": checkout for a first plan, an immediate change for an org that already pays. */
	async upgrade(orgId: string, plan: PlanId, interval: PlanInterval = "month"): Promise<boolean> {
		const paying = this.billing?.status === "active" || this.billing?.status === "past_due";
		return paying ? this.changePlan(orgId, plan, interval) : this.checkout(orgId, plan, interval);
	}

	async checkout(orgId: string, plan: PlanId, interval: PlanInterval): Promise<boolean> {
		if (plan === "free") return this.changePlan(orgId, plan, interval);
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
			this.billing = await unwrap(api.POST("/v1/orgs/{org}/billing/plan", { params: { path: { org: orgId } }, body: { plan, interval } }));
		});
	}

	async #run(what: "checkout" | "portal" | "plan", action: () => Promise<void>): Promise<boolean> {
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

/** "Upgrade to Team 2 (€9.99/month) to invite more people". */
export const upgradeText = (plan: PlanId, what = "invite more people"): string => `Upgrade to ${planLabel(plan)} to ${what}`;

/** The over-seats strip's words, or null while the org fits its plan. */
export function overSeatsText(b: Billing | null, orgName: string): { headline: string; detail: string; membersLabel: string } | null {
	if (!b?.overSeats) return null;
	const plan = planById(b.plan);
	const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
	// Solo with viewers and nobody else who edits: nobody is read-only who was not already, but the plan is for one person.
	if (!plan.viewers && planFits(plan, b.seats.used)) {
		const viewers = b.viewers.length === 1 ? "1 viewer" : `${b.viewers.length} viewers`;
		return {
			headline: `${orgName} has ${viewers}, and the ${plan.name} plan is for one person.`,
			detail: `They can still read everything, but ${orgName} takes no invites until a plan fits; ${planLabel(b.fits)} does, and viewers are free on every team plan. Monitors keep running and alerting.`,
			membersLabel: "Remove people",
		};
	}
	const headline = `${orgName} has ${people(b.seats.used)} who can edit, and the ${plan.name} plan includes ${b.seats.included ?? "any number"}.`;
	const others = b.editors.filter((e) => e.userId !== b.keeper?.userId).map((e) => e.name);
	const who = others.length <= 3 ? joinNames(others) : `${others.length - 1} others and ${others.at(-1)}`;
	const detail = b.readOnly
		? `Until a plan fits, only ${b.keeper?.name ?? "the owner"} can change things; you can view everything. Monitors keep running and alerting.`
		: `${who} can view but not change anything or run agents until a plan fits; ${planLabel(b.fits)} does. Monitors keep running and alerting.`;
	return { headline, detail, membersLabel: plan.viewers ? "Make people viewers" : "Remove people" };
}

const joinNames = (names: string[]): string => (names.length <= 1 ? (names[0] ?? "Everyone else") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The rows of the plan picker for an org with `editors` people who can edit and its viewers, who only fit a team plan. */
export function planChoices(b: Billing, interval: PlanInterval): PlanChoice[] {
	const editors = b.seats.used;
	return PLANS.map((p) => {
		const free = p.monthlyCents === 0;
		const seats = p.seats === null ? "11 people and more, no upper limit" : p.seats === 1 ? "1 person, no viewers" : `Up to ${p.seats} people`;
		const viewers = p.viewers ? 0 : b.viewers.length;
		const fits = planFits(p, editors, b.viewers.length);
		const extra = p.seats === null ? 0 : Math.max(0, editors - p.seats) + viewers;
		return {
			id: p.id,
			name: p.name,
			description: free ? `${seats}. Every feature, on your own hardware.` : `${seats}.${fits && editors > 1 ? ` Fits your ${editors}.` : ""}`,
			price: euros(priceCents(p, interval)),
			per: free ? "" : `/ ${interval}`,
			perMonth: !free && interval === "year" ? `${euros(Math.floor(p.yearlyCents / 12))} a month` : undefined,
			current: b.plan === p.id && (free || b.interval === interval),
			tooSmall: fits ? undefined : p.viewers ? `${seats}: remove ${extra} or make ${extra === 1 ? "them a viewer" : "them viewers"} first.` : `${seats}: remove ${extra === 1 ? "1 person" : `${extra} people`} first.`,
		};
	});
}
