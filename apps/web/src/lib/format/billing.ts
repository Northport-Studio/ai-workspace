import { isFree, money, priceCents, type PlanInterval } from "@yard/shared";
import type { License, Plan } from "@yard/shared/contract";
import type { Billing } from "#lib/state/billing.svelte.ts";

/** The read-only strip's words for someone without a license, or null while they can edit. */
export function readOnlyText(b: Billing | null, orgName: string): { headline: string; detail: string } | null {
	if (!b?.enabled || !b.caller.readOnly) return null;
	return {
		headline: `You can view ${orgName} but not change it.`,
		detail: `Editing needs a license, which is yours in every organization you're in; workspaces you create are yours to edit without one. Monitors keep running.`,
	};
}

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
