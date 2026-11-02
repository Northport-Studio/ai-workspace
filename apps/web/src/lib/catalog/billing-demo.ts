/**
 * What the capture shows for billing: Northport with an owner, a member whose license Northport pays for and one
 * without a license; on Enterprise; on earlier Enterprise terms; with Enterprise ending; and a person's own license.
 * Plain data, shaped like `GET /v1/orgs/{org}/billing` and `GET /v1/me/license`; the plans are a sample, not the
 * instance's (those live in the database, Admin → Plans).
 */
const UPDATED = "2026-10-01T09:00:00.000Z";
const RENEWS = "2026-11-10T09:00:00.000Z";
const sample = (id: string, name: string, summary: string, monthlyCents: number, minSeats: number, coversOrg: boolean, isDefault = false) => ({
	id,
	name,
	summary,
	version: 1,
	monthlyCents,
	yearlyCents: monthlyCents * 10,
	currency: "usd",
	limits: { minSeats, coversOrg },
	isDefault,
	buyable: { month: true, year: true },
	updatedAt: UPDATED,
});

/** The sample plans the demos choose from. */
export const demoPlanCatalog = [
	sample("free", "Free", "Read anything you are invited to, edit what you create.", 0, 1, false, true),
	sample("license", "License", "Your own license: edit in any organization you are in, and use hosted domains.", 1999, 1, false),
	sample("enterprise", "Enterprise", "A license for every member of your organization, at a lower price per seat.", 1499, 10, true),
];
const paid = demoPlanCatalog.filter((p) => p.monthlyCents > 0);
const terms = (id: string) => {
	const { isDefault: _d, buyable: _b, updatedAt: _u, ...t } = demoPlanCatalog.find((p) => p.id === id)!;
	return t;
};

const people = [
	{ userId: "usr_demo_alex", name: "Alex Kim", role: "owner", licensed: true, via: null },
	{ userId: "usr_demo_hannah", name: "Hannah Weber", role: "admin", licensed: true, via: "org" },
	{ userId: "usr_demo_sam", name: "Sam Ortiz", role: "member", licensed: false, via: null },
];

const paidLicense = {
	id: "lic_demo_hannah",
	userId: "usr_demo_hannah",
	name: "Hannah Weber",
	paidBy: "org",
	orgName: "Northport",
	plan: "license",
	interval: "month",
	status: "active",
	renewsAt: RENEWS,
	cancelAtPeriodEnd: false,
	expiresAt: null,
	free: false,
};

/** Northport on the free plan: Alex owns it, Northport pays for Hannah's license, Sam has none. */
export const DEMO_BILLING = {
	enabled: true,
	paymentsReady: true,
	plans: paid,
	enterprise: null,
	people,
	licenses: [paidLicense],
	legacy: null,
	caller: { licensed: false, via: null, free: true, readOnly: false },
	pendingInvites: 2,
	canManage: true,
	hasCustomer: true,
};

/** Sam's view of it: read-only, no license. */
export const DEMO_BILLING_READ_ONLY = { ...DEMO_BILLING, caller: { licensed: false, via: null, free: false, readOnly: true }, canManage: false };

const enterprise = {
	plan: "enterprise",
	terms: terms("enterprise"),
	interval: "month",
	status: "active",
	seats: 12,
	minSeats: 10,
	renewsAt: RENEWS,
	nextChargeCents: 12 * 1499,
	grandfathered: false,
	currentTerms: null,
	endsAt: null,
};

/** Northport on Enterprise: everyone who can edit is licensed there. */
export const DEMO_BILLING_ENTERPRISE = {
	...DEMO_BILLING,
	enterprise,
	people: people.map((p) => ({ ...p, free: false, licensed: true, via: p.via ?? (p.role === "owner" ? null : "enterprise") })),
	caller: { licensed: true, via: "enterprise", free: true, readOnly: false },
};

/** Enterprise bought at $14.99 a seat from 10 seats; the current Enterprise costs $17.99. */
export const DEMO_BILLING_GRANDFATHERED = {
	...DEMO_BILLING_ENTERPRISE,
	enterprise: { ...enterprise, grandfathered: true, currentTerms: { ...terms("enterprise"), version: 2, monthlyCents: 1799, yearlyCents: 17990 } },
};

/** Enterprise cancelled: it ends when the paid period does. */
export const DEMO_BILLING_PENDING = { ...DEMO_BILLING_ENTERPRISE, enterprise: { ...enterprise, nextChargeCents: null, endsAt: RENEWS } };

/** An instance that bills but has no Stripe key yet. */
export const DEMO_BILLING_NO_PAYMENTS = { ...DEMO_BILLING, paymentsReady: false };

/** Settings → Account → License: the person's own license, monthly. */
export const DEMO_MY_LICENSE = {
	enabled: true,
	paymentsReady: true,
	plan: demoPlanCatalog[1],
	licenses: [{ ...paidLicense, id: "lic_demo_own", userId: "usr_demo_alex", name: "Alex Kim", paidBy: "self", orgName: null }],
	licensed: true,
	hasCustomer: true,
};

/** Admin → Plans as the capture shows it: Enterprise on its second version, with orgs on the first. */
export const DEMO_ADMIN_PLAN_LIST = {
	paymentsReady: true,
	stripeDashboardUrl: "https://dashboard.stripe.com/prices",
	plans: demoPlanCatalog.map((p, i) => {
		const isPaid = p.monthlyCents > 0;
		const version = (n: number, extra: Partial<{ monthlyCents: number; yearlyCents: number; limits: typeof p.limits; orgs: number; subscribers: number }> = {}) => ({
			id: `plv_${p.id}_${n}`,
			version: n,
			monthlyCents: p.monthlyCents,
			yearlyCents: p.yearlyCents,
			currency: "usd",
			limits: p.limits,
			stripePriceMonth: isPaid ? `price_${p.id}_m${n}` : null,
			stripePriceYear: isPaid ? `price_${p.id}_y${n}` : null,
			buyable: true,
			orgs: 0,
			subscribers: 0,
			createdBy: n > 1 ? { id: "usr_demo_alex", name: "Alex Kim" } : null,
			createdAt: n > 1 ? "2026-10-01T09:00:00.000Z" : "2026-06-01T09:00:00.000Z",
			...extra,
		});
		const versions = p.id === "enterprise" ? [version(2, { monthlyCents: 1799, yearlyCents: 17990, orgs: 3, subscribers: 3 }), version(1, { orgs: 12, subscribers: 12 })] : [version(1, { orgs: [312, 0][i] ?? 0 })];
		const orgs = versions.reduce((n, v) => n + v.orgs, 0);
		return { id: p.id, name: p.name, summary: p.summary, sortOrder: i, public: true, isDefault: p.isDefault, archivedAt: null, stripeProductId: null, updatedAt: UPDATED, versions, orgs, grandfathered: orgs - versions[0]!.orgs };
	}),
};

export const DEMO_PLAN_PREVIEW = { orgs: 15, keepPrice: 12, gains: [], grandfathered: 12, summary: "12 orgs keep their price; nobody loses anything." };
