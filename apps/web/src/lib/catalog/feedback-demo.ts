/** Demo answers for the workspace Feedback page's screenshots: an inbox with entries from the form, the API and Yard's in-app feedback. */
const entry = (id: string, source: "form" | "api" | "yard", kind: "feature" | "bug" | "other", status: "new" | "seen" | "done", title: string, body: string, who: { name: string | null; email: string | null }, page: string | null, minutesAgo: number, context: unknown = null) => ({
	id: `fbe_demo${id}`,
	source,
	kind,
	title,
	body,
	...who,
	page,
	status,
	archivedAt: null,
	context,
	createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

const ENTRIES = [
	entry("1", "form", "bug", "new", "Bulk download stops at 200 assets", "I selected 340 images in the library and pressed Download. The zip only has the first 200, with no message about the rest.", { name: "Priya Raman", email: "priya@lumen-studio.example" }, null, 12),
	entry("2", "api", "feature", "new", "Keep folder structure when exporting", "Sent from the in-product help widget.", { name: null, email: "tom@harbor-press.example" }, "/library/export", 95),
	entry("3", "yard", "bug", "seen", "The spec page loses my place after a reload", "Open a long spec, scroll to the plan, reload: it starts at the top again.", { name: "Hannah Meyer", email: "hannah@northport.dev" }, "/northport/w/asset-library/c/bulk-select", 60 * 5, { appVersion: "0.31.0", viewport: { w: 1440, h: 900 } }),
	entry("4", "form", "other", "done", "Thanks for the keyboard shortcuts", "", { name: "Jo", email: null }, null, 60 * 26),
];

const FORM = { id: "fbf_demo", slug: "asset-library", title: "Asset library feedback", description: "Tell us what is missing or what went wrong.", published: true, email: "optional", publicUrl: "https://api.useyard.app/feedback/asset-library", submitUrl: "https://api.useyard.app/v1/feedback-forms/asset-library" };

export const DEMO_FEEDBACK_MOCKS = [
	{ path: "^/v1/workspaces/[^/]+/feedback$", method: "GET" as const, body: { entries: ENTRIES, inbox: ENTRIES.length, archived: 7 } },
	{ path: "^/v1/workspaces/[^/]+/feedback/settings$", method: "GET" as const, body: { form: FORM, yardConnected: true } },
	{ path: "^/v1/admin/feedback/connection$", method: "GET" as const, body: { workspace: null } },
];
