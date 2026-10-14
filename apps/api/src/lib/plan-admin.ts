/**
 * Admin → Plans (docs/public/features/billing.md → Plans): instance admins create plans, give them new versions
 * (prices, limits and the Stripe prices they pasted), order, hide, archive them and pick the default. A version is
 * never changed once orgs pay through it: a change is a new version, and the orgs on older ones are grandfathered
 * (`grandfather`): they keep their price, and get every limit the new version makes better, at once.
 */
import { type PlanInterval, type PlanLimits, isFree, newId, LIMIT_KEYS, limitChanges, limitText, mergeBetter, RequestError, sameLimits } from "@yard/shared";
import type { AdminPlan, AdminPlanVersion, PlanVersionPreview, StripePriceCheck } from "@yard/shared/contract";
import { and, count, eq, isNotNull, ne } from "drizzle-orm";
import type { z } from "zod";
import type { CreateAdminPlanBody, CreatePlanVersionBody, UpdateAdminPlanBody, UpdatePlanVersionStripeBody } from "@yard/shared/contract";
import type { Db } from "../db/client.ts";
import { org, plan, planVersion, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { type VersionRow, plansOf } from "./plans.ts";

type VersionInput = z.infer<typeof CreatePlanVersionBody>;

const STRIPE_PRICES_URL = "https://dashboard.stripe.com/prices";

export class PlanAdmin {
	constructor(private readonly deps: AppDeps) {}

	get #db(): Db {
		return this.deps.db;
	}

	/** Every plan, archived and hidden ones too, with every version and the orgs on each. */
	async list(): Promise<{ plans: AdminPlan[]; paymentsReady: boolean; stripeDashboardUrl: string }> {
		const cat = await plansOf(this.#db);
		const counts = await this.#db.select({ versionId: org.planVersionId, n: count(), paying: count(org.stripeSubscriptionId) }).from(org).groupBy(org.planVersionId);
		const byVersion = new Map(counts.map((c) => [c.versionId, c]));
		const creators = new Map((await this.#db.select({ id: user.id, name: user.name }).from(user).innerJoin(planVersion, eq(planVersion.createdBy, user.id))).map((u) => [u.id, u]));
		const plans = cat.plans.map((p): AdminPlan => {
			const versions = p.versions.map((v): AdminPlanVersion => ({
				id: v.id,
				version: v.version,
				monthlyCents: v.monthlyCents,
				yearlyCents: v.yearlyCents,
				currency: v.currency,
				limits: v.limits,
				stripePriceMonth: v.stripePriceMonth,
				stripePriceYear: v.stripePriceYear,
				buyable: isFree(v) || (!!v.stripePriceMonth && !!v.stripePriceYear),
				orgs: byVersion.get(v.id)?.n ?? 0,
				subscribers: byVersion.get(v.id)?.paying ?? 0,
				createdBy: v.createdBy ? (creators.get(v.createdBy) ?? null) : null,
				createdAt: v.createdAt.toISOString(),
			}));
			const orgs = versions.reduce((n, v) => n + v.orgs, 0);
			return {
				id: p.id,
				name: p.row.name,
				summary: p.row.summary,
				sortOrder: p.row.sortOrder,
				public: p.row.public,
				isDefault: p.row.isDefault,
				archivedAt: p.row.archivedAt?.toISOString() ?? null,
				stripeProductId: p.row.stripeProductId,
				updatedAt: p.row.updatedAt.toISOString(),
				versions,
				orgs,
				grandfathered: orgs - (versions[0]?.orgs ?? 0),
			};
		});
		return { plans, paymentsReady: this.deps.billing.paymentsReady, stripeDashboardUrl: STRIPE_PRICES_URL };
	}

	async get(id: string): Promise<AdminPlan> {
		const found = (await this.list()).plans.find((p) => p.id === id);
		if (!found) throw new RequestError(404, "not_found", "There is no such plan.");
		return found;
	}

	async create(body: z.infer<typeof CreateAdminPlanBody>, actorId: string): Promise<AdminPlan> {
		const cat = await plansOf(this.#db);
		if (cat.byId.has(body.id)) throw new RequestError(409, "plan_exists", `A plan with the id ${body.id} exists already.`);
		const version = await this.#checkVersion(body);
		const sortOrder = Math.max(-1, ...cat.plans.map((p) => p.row.sortOrder)) + 1;
		await this.#db.transaction(async (tx) => {
			await tx.insert(plan).values({ id: body.id, name: body.name, summary: body.summary, public: body.public, sortOrder, stripeProductId: body.stripeProductId ?? null });
			await tx.insert(planVersion).values({ id: newId("plv"), planId: body.id, version: 1, ...version, createdBy: actorId });
		});
		await this.deps.billing.plansChanged();
		return this.get(body.id);
	}

	/** Name, summary, visibility, default, archive: no new version. */
	async update(id: string, body: z.infer<typeof UpdateAdminPlanBody>): Promise<AdminPlan> {
		const cat = await plansOf(this.#db);
		const p = cat.byId.get(id);
		if (!p) throw new RequestError(404, "not_found", "There is no such plan.");
		if (body.archived && p.row.isDefault) throw new RequestError(409, "default_plan", "The default plan cannot be archived: make another plan the default first.");
		if (body.isDefault && !isFree(p.current)) throw new RequestError(409, "default_plan_paid", "The default plan has to be free: every new organization and every ended subscription falls back to it.");
		if (body.isDefault && p.row.archivedAt && body.archived !== false) throw new RequestError(409, "default_plan", "An archived plan cannot be the default.");
		const set: Partial<typeof plan.$inferInsert> = { updatedAt: new Date() };
		if (body.name !== undefined) set.name = body.name;
		if (body.summary !== undefined) set.summary = body.summary;
		if (body.public !== undefined) set.public = body.public;
		if (body.stripeProductId !== undefined) set.stripeProductId = body.stripeProductId;
		if (body.archived !== undefined) set.archivedAt = body.archived ? (p.row.archivedAt ?? new Date()) : null;
		await this.#db.transaction(async (tx) => {
			if (body.isDefault && !p.row.isDefault) await tx.update(plan).set({ isDefault: false }).where(eq(plan.isDefault, true));
			await tx.update(plan).set({ ...set, ...(body.isDefault ? { isDefault: true } : {}) }).where(eq(plan.id, id));
		});
		await this.deps.billing.plansChanged();
		return this.get(id);
	}

	/** The order on the pricing page and the picker: the ids given come first, in that order. */
	async reorder(ids: string[]): Promise<void> {
		const cat = await plansOf(this.#db);
		const order = [...new Set(ids.filter((id) => cat.byId.has(id))), ...cat.plans.map((p) => p.id).filter((id) => !ids.includes(id))];
		await this.#db.transaction(async (tx) => {
			for (const [i, id] of order.entries()) await tx.update(plan).set({ sortOrder: i, updatedAt: new Date() }).where(eq(plan.id, id));
		});
		await this.deps.billing.plansChanged();
	}

	/** Only a plan nobody is on (nor waiting to move to): one people used stays, archived. */
	async remove(id: string): Promise<void> {
		const cat = await plansOf(this.#db);
		const p = cat.byId.get(id);
		if (!p) throw new RequestError(404, "not_found", "There is no such plan.");
		if (p.row.isDefault) throw new RequestError(409, "default_plan", "The default plan cannot be deleted.");
		const [on] = await this.#db.select({ n: count() }).from(org).where(eq(org.plan, id));
		const waiting = await this.#db.select({ n: count() }).from(org).innerJoin(planVersion, eq(planVersion.id, org.pendingPlanVersionId)).where(eq(planVersion.planId, id));
		if ((on?.n ?? 0) + (waiting[0]?.n ?? 0) > 0) throw new RequestError(409, "plan_in_use", `${on?.n ?? 0} organizations are on ${p.name}: archive it instead, so they keep it and nobody new can choose it.`);
		await this.#db.delete(plan).where(eq(plan.id, id));
		await this.deps.billing.plansChanged();
	}

	/* ---------------------------------------------------------------------------------------------------------
	 * Versions
	 * ------------------------------------------------------------------------------------------------------- */

	/** What saving this version would do to the orgs on older versions of the plan. */
	async preview(id: string, body: VersionInput): Promise<PlanVersionPreview> {
		const cat = await plansOf(this.#db);
		const p = cat.byId.get(id);
		if (!p) throw new RequestError(404, "not_found", "There is no such plan.");
		const rows = await this.#db.select({ id: org.id, limits: org.limits, planVersionId: org.planVersionId, paying: org.stripeSubscriptionId }).from(org).where(eq(org.plan, id));
		const gains = new Map<string, number>();
		let grandfathered = 0;
		let keepPrice = 0;
		const priceChanges = body.monthlyCents !== p.current.monthlyCents || body.yearlyCents !== p.current.yearlyCents;
		for (const row of rows) {
			const had = row.limits ?? (row.planVersionId ? cat.versions.get(row.planVersionId)?.limits : undefined) ?? p.current.limits;
			for (const change of limitChanges(had, body.limits)) if (change.better) gains.set(gainText(change.key, change.from, change.to), (gains.get(gainText(change.key, change.from, change.to)) ?? 0) + 1);
			if (!sameLimits(mergeBetter(had, body.limits), body.limits)) grandfathered++;
			if (row.paying) keepPrice++;
		}
		const parts = [rows.length === 0 ? "No organization is on this plan yet" : priceChanges && keepPrice ? `${orgs(keepPrice)} keep their price` : `${orgs(rows.length)} keep what they have`];
		for (const [text, n] of gains) parts.push(`${orgs(n)} gain ${text}`);
		if (grandfathered) parts.push(`${orgs(grandfathered)} keep a better limit than the new terms (grandfathered)`);
		if (rows.length) parts.push("nobody loses anything");
		return { orgs: rows.length, keepPrice, gains: [...gains].map(([text, n]) => ({ text, orgs: n })), grandfathered, summary: `${parts.join("; ")}.` };
	}

	/**
	 * Saves a new version and grandfathers every org on an older one, in one transaction: each keeps its version
	 * (and price) and gets the better of its limits and the new version's.
	 */
	async addVersion(id: string, body: VersionInput, actorId: string): Promise<{ plan: AdminPlan; preview: PlanVersionPreview }> {
		const cat = await plansOf(this.#db);
		const p = cat.byId.get(id);
		if (!p) throw new RequestError(404, "not_found", "There is no such plan.");
		if (p.row.isDefault && (body.monthlyCents > 0 || body.yearlyCents > 0)) throw new RequestError(409, "default_plan_paid", "The default plan has to be free: make another plan the default before giving this one a price.");
		const preview = await this.preview(id, body);
		const version = await this.#checkVersion(body);
		const newVersion = { id: newId("plv"), planId: id, version: p.current.version + 1, ...version, createdBy: actorId };
		await this.#db.transaction(async (tx) => {
			await tx.insert(planVersion).values(newVersion);
			await tx.update(plan).set({ updatedAt: new Date() }).where(eq(plan.id, id));
			const rows = await tx.select({ id: org.id, limits: org.limits, planVersionId: org.planVersionId }).from(org).where(and(eq(org.plan, id), ne(org.planVersionId, newVersion.id)));
			for (const row of rows) {
				const had = row.limits ?? (row.planVersionId ? cat.versions.get(row.planVersionId)?.limits : undefined) ?? p.current.limits;
				await tx.update(org).set({ limits: mergeBetter(had, body.limits), grandfathered: true }).where(eq(org.id, row.id));
			}
		});
		await this.deps.billing.plansChanged();
		return { plan: await this.get(id), preview };
	}

	/** Fills in or corrects the Stripe prices of a version nobody pays through yet (one saved before Stripe was set up). */
	async setStripePrices(id: string, versionNo: number, body: z.infer<typeof UpdatePlanVersionStripeBody>): Promise<AdminPlan> {
		const [v] = await this.#db.select().from(planVersion).where(and(eq(planVersion.planId, id), eq(planVersion.version, versionNo)));
		if (!v) throw new RequestError(404, "not_found", "There is no such version.");
		if (isFree(v)) throw new RequestError(409, "free_plan", "A free version has no Stripe prices.");
		const [paying] = await this.#db.select({ n: count() }).from(org).where(and(eq(org.planVersionId, v.id), isNotNull(org.stripeSubscriptionId)));
		if ((paying?.n ?? 0) > 0) throw new RequestError(409, "version_in_use", `${orgs(paying!.n)} pay through version ${v.version}'s prices: give the plan a new version instead.`);
		const next = { stripePriceMonth: body.stripePriceMonth === undefined ? v.stripePriceMonth : body.stripePriceMonth, stripePriceYear: body.stripePriceYear === undefined ? v.stripePriceYear : body.stripePriceYear };
		await this.#assertPrices({ ...v, ...next });
		await this.#db.update(planVersion).set(next).where(eq(planVersion.id, v.id));
		await this.#db.update(plan).set({ updatedAt: new Date() }).where(eq(plan.id, id));
		await this.deps.billing.plansChanged();
		return this.get(id);
	}

	/** What Stripe says about each price id of a version, for Admin → Plans. Empty without a Stripe key. */
	async checkVersion(id: string, versionNo: number): Promise<StripePriceCheck[]> {
		const [v] = await this.#db.select().from(planVersion).where(and(eq(planVersion.planId, id), eq(planVersion.version, versionNo)));
		if (!v) throw new RequestError(404, "not_found", "There is no such version.");
		if (!this.deps.billing.paymentsReady) return [];
		return this.#checks(v);
	}

	async #checks(v: Pick<VersionRow, "monthlyCents" | "yearlyCents" | "currency" | "stripePriceMonth" | "stripePriceYear">): Promise<StripePriceCheck[]> {
		const out: StripePriceCheck[] = [];
		for (const interval of ["month", "year"] as PlanInterval[]) {
			const priceId = interval === "month" ? v.stripePriceMonth : v.stripePriceYear;
			if (!priceId) continue;
			const problem = await this.deps.billing.checkPrice(priceId, interval, interval === "month" ? v.monthlyCents : v.yearlyCents, v.currency);
			out.push({ interval, priceId, ok: !problem, problem });
		}
		return out;
	}

	/** With a Stripe key, every pasted price has to match; without one they are saved unchecked (checked at checkout). */
	async #assertPrices(v: Pick<VersionRow, "monthlyCents" | "yearlyCents" | "currency" | "stripePriceMonth" | "stripePriceYear">): Promise<void> {
		if (!this.deps.billing.paymentsReady) return;
		const problems = (await this.#checks(v)).flatMap((c) => (c.problem ? [c.problem] : []));
		if (problems.length) throw new RequestError(422, "stripe_price_mismatch", `Stripe's prices do not match this version: ${problems.join(" ")}`);
	}

	/** The columns of a new version, its Stripe prices checked. A free version has none. */
	async #checkVersion(body: VersionInput) {
		const free = body.monthlyCents === 0 && body.yearlyCents === 0;
		if (!free && (body.monthlyCents === 0 || body.yearlyCents === 0)) throw new RequestError(422, "invalid_request", "A paid plan has a price for each interval: monthly and yearly.");
		for (const key of LIMIT_KEYS) if (!(key in body.limits)) throw new RequestError(422, "invalid_request", `The limits need ${key}.`);
		const v = {
			monthlyCents: body.monthlyCents,
			yearlyCents: body.yearlyCents,
			// Licenses are priced in US dollars (docs/public/features/billing.md).
			currency: "usd",
			limits: body.limits as PlanLimits,
			stripePriceMonth: free ? null : (body.stripePriceMonth ?? null),
			stripePriceYear: free ? null : (body.stripePriceYear ?? null),
		};
		await this.#assertPrices(v);
		return v;
	}
}

const orgs = (n: number) => (n === 1 ? "1 org" : `${n} orgs`);

/** "fewer seats to buy at least (10 → 5)", "licenses every member of the organization". */
function gainText(key: string, from: unknown, to: unknown): string {
	if (key === "minSeats" && typeof from === "number" && typeof to === "number") return `a minimum of ${to} ${to === 1 ? "seat" : "seats"} instead of ${from}`;
	return limitText(key as "minSeats" | "coversOrg", to);
}
