import type { PlanLimits } from "@yard/shared";
import type { AdminPlan, PlanVersionPreview, StripePriceCheck } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

/** The fields of a version as the editor holds them: prices as typed (per seat), the minimum seats as text. */
export interface VersionDraft {
	monthly: string;
	yearly: string;
	seats: string;
	/** Bought by an organization for all its members (Enterprise); off: one person's license. */
	coversOrg: boolean;
	stripePriceMonth: string;
	stripePriceYear: string;
}

export const draftOf = (p?: Pick<AdminPlan, "versions">): VersionDraft => {
	const v = p?.versions[0];
	return {
		monthly: v ? (v.monthlyCents / 100).toFixed(2) : "",
		yearly: v ? (v.yearlyCents / 100).toFixed(2) : "",
		seats: v ? String(v.limits.minSeats) : "1",
		coversOrg: v?.limits.coversOrg ?? false,
		stripePriceMonth: v?.stripePriceMonth ?? "",
		stripePriceYear: v?.stripePriceYear ?? "",
	};
};

const cents = (amount: string): number => Math.round(Number(amount.replace(",", ".").trim() || "0") * 100);

/** A draft as the API takes it, or why it cannot be sent. */
export function versionBody(d: VersionDraft): { body?: { monthlyCents: number; yearlyCents: number; limits: PlanLimits; stripePriceMonth: string | null; stripePriceYear: string | null }; problem?: string } {
	const monthlyCents = cents(d.monthly);
	const yearlyCents = cents(d.yearly);
	if (!Number.isFinite(monthlyCents) || !Number.isFinite(yearlyCents) || monthlyCents < 0 || yearlyCents < 0) return { problem: "Prices are dollar amounts per seat, like 19.99." };
	const seats = Number(d.seats.trim() || "1");
	if (!Number.isInteger(seats) || seats < 1) return { problem: "The minimum seats is a whole number from 1." };
	return { body: { monthlyCents, yearlyCents, limits: { minSeats: seats, coversOrg: d.coversOrg }, stripePriceMonth: d.stripePriceMonth.trim() || null, stripePriceYear: d.stripePriceYear.trim() || null } };
}

/**
 * Admin → Plans: every plan with its versions, and the changes an admin makes. Saving new prices or limits makes a
 * new version; the preview says first what it does to the orgs on the plan.
 */
export class AdminPlansState {
	plans = $state.raw<AdminPlan[] | null>(null);
	paymentsReady = $state(false);
	stripeDashboardUrl = $state("https://dashboard.stripe.com/prices");
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	preview = $state.raw<{ planId: string; preview: PlanVersionPreview } | null>(null);
	checks = $state.raw<Record<string, StripePriceCheck[]>>({});

	async load(): Promise<void> {
		try {
			const res = await unwrap(api.GET("/v1/admin/plans", {}));
			this.plans = res.plans as AdminPlan[];
			this.paymentsReady = res.paymentsReady;
			this.stripeDashboardUrl = res.stripeDashboardUrl;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	#replace(plan: AdminPlan): void {
		this.plans = (this.plans ?? []).some((p) => p.id === plan.id) ? this.plans!.map((p) => (p.id === plan.id ? plan : p)) : [...(this.plans ?? []), plan];
	}

	create(input: { id: string; name: string; summary: string; draft: VersionDraft }): Promise<boolean> {
		const { body, problem } = versionBody(input.draft);
		if (!body) return this.#fail(problem!);
		return this.#run("create", async () => {
			this.#replace((await unwrap(api.POST("/v1/admin/plans", { body: { id: input.id.trim(), name: input.name.trim(), summary: input.summary.trim(), public: true, ...body } }))) as AdminPlan);
		});
	}

	update(id: string, patch: { name?: string; summary?: string; public?: boolean; isDefault?: true; archived?: boolean }): Promise<boolean> {
		return this.#run(`update:${id}`, async () => {
			this.#replace((await unwrap(api.PATCH("/v1/admin/plans/{id}", { params: { path: { id } }, body: patch }))) as AdminPlan);
			// Making one the default changes the one before it too.
			if (patch.isDefault) await this.load();
		});
	}

	/** Moves a plan one place up or down. */
	move(id: string, by: -1 | 1): Promise<boolean> {
		const ids = (this.plans ?? []).map((p) => p.id);
		const at = ids.indexOf(id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= ids.length) return Promise.resolve(false);
		[ids[at], ids[to]] = [ids[to]!, ids[at]!];
		return this.#run(`order:${id}`, async () => {
			this.plans = (await unwrap(api.PUT("/v1/admin/plans/order", { body: { ids } }))).plans as AdminPlan[];
		});
	}

	remove(id: string): Promise<boolean> {
		return this.#run(`remove:${id}`, async () => {
			await unwrap(api.DELETE("/v1/admin/plans/{id}", { params: { path: { id } } }));
			this.plans = (this.plans ?? []).filter((p) => p.id !== id);
		});
	}

	/** What saving the draft as a new version would do; shown before saving. */
	previewVersion(id: string, draft: VersionDraft): Promise<boolean> {
		const { body, problem } = versionBody(draft);
		if (!body) return this.#fail(problem!);
		return this.#run(`preview:${id}`, async () => {
			this.preview = { planId: id, preview: await unwrap(api.POST("/v1/admin/plans/{id}/versions/preview", { params: { path: { id } }, body })) };
		});
	}

	saveVersion(id: string, draft: VersionDraft): Promise<boolean> {
		const { body, problem } = versionBody(draft);
		if (!body) return this.#fail(problem!);
		return this.#run(`version:${id}`, async () => {
			const saved = await unwrap(api.POST("/v1/admin/plans/{id}/versions", { params: { path: { id } }, body }));
			this.#replace(saved.plan as AdminPlan);
			this.preview = null;
		});
	}

	setStripePrices(id: string, version: number, prices: { stripePriceMonth: string; stripePriceYear: string }): Promise<boolean> {
		return this.#run(`stripe:${id}:${version}`, async () => {
			const body = { stripePriceMonth: prices.stripePriceMonth.trim() || null, stripePriceYear: prices.stripePriceYear.trim() || null };
			this.#replace((await unwrap(api.PATCH("/v1/admin/plans/{id}/versions/{version}/stripe", { params: { path: { id, version } }, body }))) as AdminPlan);
		});
	}

	check(id: string, version: number): Promise<boolean> {
		return this.#run(`check:${id}:${version}`, async () => {
			const { checks } = await unwrap(api.GET("/v1/admin/plans/{id}/versions/{version}/stripe", { params: { path: { id, version } } }));
			this.checks = { ...this.checks, [`${id}:${version}`]: checks };
		});
	}

	async #fail(problem: string): Promise<boolean> {
		this.error = problem;
		return false;
	}

	async #run(action: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
