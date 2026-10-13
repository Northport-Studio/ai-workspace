/**
 * The plans, from the database (docs/public/features/billing.md). Instance admins manage them in Admin → Plans
 * (`lib/plan-admin.ts`); everything else reads them through `plansOf`, cached per database for a short while and
 * dropped at once when an admin saves (`invalidatePlans`, and the `plans.changed` cluster message for the other
 * API processes).
 */
import { type PlanInterval, type PlanLimits, type PlanTermsLike, isFree, smallestPlanFor as smallestOf } from "@yard/shared";
import type { Plan as PlanDto, PlanList, PlanTerms } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { org, plan, planVersion, setting } from "../db/schema/index.ts";

export type PlanRow = typeof plan.$inferSelect;
export type VersionRow = typeof planVersion.$inferSelect;

/** A plan with its versions; its prices and limits are those of its current (newest) version. */
export interface CatalogPlan extends PlanTermsLike {
	id: string;
	row: PlanRow;
	current: VersionRow;
	/** Newest first. */
	versions: VersionRow[];
	/** Public and not archived: shown, and open to new subscribers. */
	choosable: boolean;
}

export interface Catalog {
	/** Every plan, archived and hidden ones too, in order. */
	plans: CatalogPlan[];
	byId: Map<string, CatalogPlan>;
	versions: Map<string, VersionRow>;
	defaultPlan: CatalogPlan;
	/** The newest change to a public plan. */
	updatedAt: Date | null;
}

const TTL_MS = 30_000;
const cache = new WeakMap<object, { at: number; value: Promise<Catalog> }>();

/** The plans of the app on this database. */
export function plansOf(db: Db): Promise<Catalog> {
	const hit = cache.get(db);
	if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
	const value = load(db);
	cache.set(db, { at: Date.now(), value });
	value.catch(() => cache.delete(db));
	return value;
}

/** Drops the cached plans: an admin changed them. */
export const invalidatePlans = (db: Db): void => void cache.delete(db);

async function load(db: Db): Promise<Catalog> {
	const rows = await db.select().from(plan);
	const versions = await db.select().from(planVersion);
	const byPlan = new Map<string, VersionRow[]>();
	for (const v of versions) byPlan.set(v.planId, [...(byPlan.get(v.planId) ?? []), v]);
	const plans: CatalogPlan[] = [];
	for (const row of rows.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))) {
		const list = (byPlan.get(row.id) ?? []).sort((a, b) => b.version - a.version);
		const current = list[0];
		if (!current) continue;
		plans.push({ id: row.id, name: row.name, monthlyCents: current.monthlyCents, yearlyCents: current.yearlyCents, limits: current.limits, row, current, versions: list, choosable: row.public && !row.archivedAt });
	}
	const defaultPlan = plans.find((p) => p.row.isDefault) ?? plans[0];
	if (!defaultPlan) throw new Error("There is no plan: the migration that seeds them has not run.");
	const updated = plans.filter((p) => p.choosable).map((p) => p.row.updatedAt.getTime());
	return { plans, byId: new Map(plans.map((p) => [p.id, p])), versions: new Map(versions.map((v) => [v.id, v])), defaultPlan, updatedAt: updated.length ? new Date(Math.max(...updated)) : null };
}

/** The plans people can choose: public and not archived, in order. */
export const choosable = (cat: Catalog): CatalogPlan[] => cat.plans.filter((p) => p.choosable);

/** The cheapest plan people can choose with room for `editors` and `viewers`; null when none has. */
export const smallestPlanFor = (cat: Catalog, editors: number, viewers = 0): CatalogPlan | null => smallestOf(choosable(cat), editors, viewers);

/** The plan a version belongs to, priced and limited as that version (an org's own terms). */
export function termsOf(cat: Catalog, version: VersionRow): PlanTermsLike & { id: string; plan: CatalogPlan | undefined; version: VersionRow } {
	const p = cat.byId.get(version.planId);
	return { id: version.planId, name: p?.name ?? version.planId, monthlyCents: version.monthlyCents, yearlyCents: version.yearlyCents, limits: version.limits, plan: p, version };
}

/** The version an org is on: the one it bought, or the default plan's current one for a row that never got one. */
export const versionOf = (cat: Catalog, row: Pick<typeof org.$inferSelect, "planVersionId">): VersionRow => (row.planVersionId && cat.versions.get(row.planVersionId)) || cat.defaultPlan.current;

/** What is enforced for an org: its own limits, or its version's for a row that never got them. */
export const limitsOf = (cat: Catalog, row: Pick<typeof org.$inferSelect, "planVersionId" | "limits">): PlanLimits => row.limits ?? versionOf(cat, row).limits;

/** The columns of an org that starts on (or falls back to) the default plan. */
export function defaultTerms(cat: Catalog) {
	const v = cat.defaultPlan.current;
	return { plan: cat.defaultPlan.id, planVersionId: v.id, limits: v.limits, grandfathered: false };
}

/** The Stripe price of a version for an interval. */
export const stripePrice = (version: VersionRow, interval: PlanInterval): string | null => (interval === "year" ? version.stripePriceYear : version.stripePriceMonth);

/** The version a Stripe price belongs to (the newest, should two share it), or null for a price this instance does not know. */
export function versionForPrice(cat: Catalog, priceId: string): { version: VersionRow; interval: PlanInterval } | null {
	let found: { version: VersionRow; interval: PlanInterval } | null = null;
	for (const v of cat.versions.values()) {
		const interval = v.stripePriceMonth === priceId ? "month" : v.stripePriceYear === priceId ? "year" : null;
		if (interval && (!found || v.createdAt.getTime() > found.version.createdAt.getTime() || (v.createdAt.getTime() === found.version.createdAt.getTime() && v.version > found.version.version))) found = { version: v, interval };
	}
	return found;
}

/** Stripe prices are set for every interval a paid version is sold in. */
export const buyable = (version: VersionRow): { month: boolean; year: boolean } => ({ month: !!version.stripePriceMonth, year: !!version.stripePriceYear });
export const fullyBuyable = (version: VersionRow): boolean => isFree(version) || (!!version.stripePriceMonth && !!version.stripePriceYear);

export function termsDto(cat: Catalog, version: VersionRow): PlanTerms {
	const p = cat.byId.get(version.planId);
	return { id: version.planId, name: p?.name ?? version.planId, summary: p?.row.summary ?? "", version: version.version, monthlyCents: version.monthlyCents, yearlyCents: version.yearlyCents, currency: version.currency, limits: version.limits };
}

export function planDto(cat: Catalog, p: CatalogPlan): PlanDto {
	return { ...termsDto(cat, p.current), isDefault: p.row.isDefault, buyable: buyable(p.current), updatedAt: p.row.updatedAt.toISOString() };
}

/** `GET /v1/plans`. */
export function publicPlans(cat: Catalog): PlanList {
	return { plans: choosable(cat).map((p) => planDto(cat, p)), updatedAt: cat.updatedAt?.toISOString() ?? null };
}

/* -------------------------------------------------------------------------------------------------------------
 * Stripe prices from before plans were data
 * ----------------------------------------------------------------------------------------------------------- */

const LEGACY_IMPORTED = "billing.legacyStripePricesImported";

/**
 * Plans used to take their Stripe prices from `STRIPE_PRICE_<PLAN>_<INTERVAL>`. The migration seeded those plans as
 * version 1; this copies the variables into it once, so live subscriptions keep matching their plan. After that the
 * variables are not read again: the prices live in Admin → Plans.
 */
export async function importLegacyStripePrices(db: Db, source: Record<string, string | undefined> = process.env): Promise<number> {
	const [done] = await db.select().from(setting).where(eq(setting.key, LEGACY_IMPORTED));
	if (done) return 0;
	let filled = 0;
	for (const v of await db.select().from(planVersion).where(eq(planVersion.version, 1))) {
		const read = (interval: string) => source[`STRIPE_PRICE_${v.planId.toUpperCase()}_${interval}`]?.trim() || null;
		const month = v.stripePriceMonth ?? read("MONTH");
		const year = v.stripePriceYear ?? read("YEAR");
		if (month === v.stripePriceMonth && year === v.stripePriceYear) continue;
		await db.update(planVersion).set({ stripePriceMonth: month, stripePriceYear: year }).where(eq(planVersion.id, v.id));
		filled++;
	}
	await db.insert(setting).values({ key: LEGACY_IMPORTED, value: { at: new Date().toISOString(), filled } }).onConflictDoNothing();
	if (filled) console.log(JSON.stringify({ tag: "billing_legacy_prices_imported", versions: filled }));
	invalidatePlans(db);
	return filled;
}
