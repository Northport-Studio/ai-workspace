/** The sections of the instance admin pages, under `/admin`: the page's own list and the Settings menu's instance admin scope. */
export const ADMIN_SECTIONS = [
	{ id: "", label: "Overview" },
	{ id: "orgs", label: "Organizations" },
	{ id: "plans", label: "Plans" },
	{ id: "users", label: "People" },
	{ id: "runners", label: "Runners" },
	{ id: "public-hosting", label: "Public hosting" },
	{ id: "storage", label: "Storage" },
	{ id: "usage", label: "AI usage" },
	{ id: "feedback", label: "Feedback" },
	{ id: "email", label: "Email" },
	{ id: "audit", label: "Audit log" },
	{ id: "system", label: "System" },
] as const;
