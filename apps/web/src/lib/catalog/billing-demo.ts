/**
 * What the capture shows for billing: Northport on Solo with three people who can edit (over its seats), on Team 5,
 * on earlier terms of Team 5, and with a downgrade waiting. Plain data, shaped like `GET /v1/orgs/{org}/billing`;
 * the plans are a sample, not the instance's (those live in the database, Admin → Plans).
 */
const editors = [
	{ userId: "usr_demo_alex", name: "Alex Kim", role: "owner" },
	{ userId: "usr_demo_hannah", name: "Hannah Weber", role: "admin" },
	{ userId: "usr_demo_sam", name: "Sam Ortiz", role: "member" },
];

const UPDATED = "2026-10-01T09:00:00.000Z";
const sample = (id: string, name: string, summary: string, monthlyCents: number, editorSeats: number | null, viewers: boolean, isDefault = false) => ({
	id,
	name,
	summary,
	version: 1,
	monthlyCents,
	yearlyCents: monthlyCents * 10,
	currency: "eur",
	limits: { editorSeats, viewers },
	isDefault,
	buyable: { month: true, year: true },
	updatedAt: UPDATED,
});

/** The sample plans the demos choose from. */
export const demoPlanCatalog = [
	sample("free", "Solo", "One person. Every feature, on your own hardware.", 0, 1, false, true),
	sample("team2", "Team 2", "Up to 2 people working together in shared workspaces.", 999, 2, true),
	sample("team5", "Team 5", "Up to 5 people.", 1999, 5, true),
	sample("team10", "Team 10", "Up to 10 people.", 2999, 10, true),
	sample("business", "Business", "11 people and more, with no upper limit.", 4999, null, true),
];
const terms = (id: string) => {
	const { isDefault: _d, buyable: _b, updatedAt: _u, ...t } = demoPlanCatalog.find((p) => p.id === id)!;
	return t;
};

export const DEMO_BILLING_OVER_SEATS = {
	enabled: true,
	paymentsReady: true,
	plan: "free",
	interval: null,
	terms: terms("free"),
	limits: { editorSeats: 1, viewers: false },
	grandfathered: false,
	currentTerms: null,
	pending: null,
	plans: demoPlanCatalog,
	status: "none",
	seats: { used: 3, included: 1 },
	editors,
	viewers: [{ userId: "usr_demo_priya", name: "Priya Shah", role: "viewer" }],
	pendingInvites: 2,
	overSeats: true,
	keeper: { userId: "usr_demo_alex", name: "Alex Kim" },
	readOnly: false,
	fits: "team5",
	upgradeTo: "team5",
	renewsAt: null,
	nextChargeCents: null,
	canManage: true,
	hasCustomer: false,
};

export const DEMO_BILLING_TEAM5 = {
	...DEMO_BILLING_OVER_SEATS,
	plan: "team5",
	interval: "year",
	terms: terms("team5"),
	limits: { editorSeats: 5, viewers: true },
	status: "active",
	seats: { used: 3, included: 5 },
	overSeats: false,
	upgradeTo: null,
	renewsAt: "2027-10-10T09:00:00.000Z",
	nextChargeCents: 19990,
	hasCustomer: true,
};

/** Team 5 bought at €19.99 for 5 people; the current Team 5 costs €24.99 for 4. */
export const DEMO_BILLING_GRANDFATHERED = {
	...DEMO_BILLING_TEAM5,
	interval: "month",
	nextChargeCents: 1999,
	grandfathered: true,
	currentTerms: { ...terms("team5"), version: 2, monthlyCents: 2499, yearlyCents: 24990, limits: { editorSeats: 4, viewers: true } },
	plans: demoPlanCatalog.map((p) => (p.id === "team5" ? { ...p, version: 2, monthlyCents: 2499, yearlyCents: 24990, limits: { editorSeats: 4, viewers: true } } : p)),
};

/** Team 5, moving to Team 2 when the paid period ends. */
export const DEMO_BILLING_PENDING = {
	...DEMO_BILLING_TEAM5,
	seats: { used: 2, included: 5 },
	editors: editors.slice(0, 2),
	pending: { plan: "team2", name: "Team 2", interval: "year", at: "2027-10-10T09:00:00.000Z" },
};

/** An instance that bills but has no Stripe key yet. */
export const DEMO_BILLING_NO_PAYMENTS = { ...DEMO_BILLING_OVER_SEATS, paymentsReady: false };

/** Admin → Plans as the capture shows it: Team 5 on its second version, with orgs on the first; Team 10 not buyable yet. */
export const DEMO_ADMIN_PLAN_LIST = {
	paymentsReady: true,
	stripeDashboardUrl: "https://dashboard.stripe.com/prices",
	plans: demoPlanCatalog.map((p, i) => {
		const paid = p.monthlyCents > 0;
		const version = (n: number, extra: Partial<{ monthlyCents: number; yearlyCents: number; limits: typeof p.limits; orgs: number; subscribers: number }> = {}) => ({
			id: `plv_${p.id}_${n}`,
			version: n,
			monthlyCents: p.monthlyCents,
			yearlyCents: p.yearlyCents,
			currency: "eur",
			limits: p.limits,
			stripePriceMonth: paid && p.id !== "team10" ? `price_${p.id}_m${n}` : null,
			stripePriceYear: paid && p.id !== "team10" ? `price_${p.id}_y${n}` : null,
			buyable: !paid || p.id !== "team10",
			orgs: 0,
			subscribers: 0,
			createdBy: n > 1 ? { id: "usr_demo_alex", name: "Alex Kim" } : null,
			createdAt: n > 1 ? "2026-10-01T09:00:00.000Z" : "2026-06-01T09:00:00.000Z",
			...extra,
		});
		const versions = p.id === "team5" ? [version(2, { monthlyCents: 2499, yearlyCents: 24990, limits: { editorSeats: 4, viewers: true }, orgs: 3, subscribers: 3 }), version(1, { orgs: 40, subscribers: 38 })] : [version(1, { orgs: [312, 58, 0, 9, 4][i] ?? 0, subscribers: paid ? ([0, 55, 0, 9, 4][i] ?? 0) : 0 })];
		const orgs = versions.reduce((n, v) => n + v.orgs, 0);
		return { id: p.id, name: p.name, summary: p.summary, sortOrder: i, public: true, isDefault: p.isDefault, archivedAt: null, stripeProductId: null, updatedAt: UPDATED, versions, orgs, grandfathered: orgs - versions[0]!.orgs };
	}),
};

export const DEMO_PLAN_PREVIEW = { orgs: 43, keepPrice: 41, gains: [], grandfathered: 40, summary: "41 orgs keep their price; 40 orgs keep a better limit than the new terms (grandfathered); nobody loses anything." };
