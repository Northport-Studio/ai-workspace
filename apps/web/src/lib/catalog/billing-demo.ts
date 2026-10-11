/** What the capture shows for billing: Northport on Solo with three people who can edit (over its seats). Plain data. */
const editors = [
	{ userId: "usr_demo_alex", name: "Alex Kim", role: "owner" },
	{ userId: "usr_demo_hannah", name: "Hannah Weber", role: "admin" },
	{ userId: "usr_demo_sam", name: "Sam Ortiz", role: "member" },
];

export const DEMO_BILLING_OVER_SEATS = {
	enabled: true,
	plan: "free",
	interval: null,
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
	status: "active",
	seats: { used: 3, included: 5 },
	overSeats: false,
	upgradeTo: null,
	renewsAt: "2027-10-10T09:00:00.000Z",
	nextChargeCents: 19990,
	hasCustomer: true,
};
