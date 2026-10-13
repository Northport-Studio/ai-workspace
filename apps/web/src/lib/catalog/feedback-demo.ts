/** Demo answers for the workspace Feedback page's screenshots: an inbox with entries from the form, the API and Yard's in-app feedback, one of them with what was made from it. */
const made = (kind: "project" | "prototype", id: string, title: string, minutesAgo: number, board: string | null = null) => ({ kind, id, title, slug: kind === "project" ? id : null, sheetId: null, board, by: { id: "usr_demo", name: "Alex Kim" }, at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), removed: false });

const entry = (id: string, source: "form" | "api" | "yard", kind: "feature" | "bug" | "other", status: "new" | "seen" | "done", title: string, body: string, who: { name: string | null; email: string | null }, page: string | null, minutesAgo: number, context: unknown = null) => ({
	id: `fbe_demo${id}`,
	source,
	kind,
	title,
	body,
	...who,
	page,
	status,
	statusBy: null as { id: string | null; name: string; project: { id: string; title: string } | null } | null,
	statusAt: null as string | null,
	archivedAt: null,
	context,
	made: [] as ReturnType<typeof made>[],
	createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

const ENTRIES = [
	entry("1", "form", "bug", "new", "Bulk download stops at 200 assets", "I selected 340 images in the library and pressed Download. The zip only has the first 200, with no message about the rest.", { name: "Priya Raman", email: "priya@lumen-studio.example" }, null, 12),
	entry("2", "api", "feature", "new", "Keep folder structure when exporting", "Sent from the in-product help widget.", { name: null, email: "tom@harbor-press.example" }, "/library/export", 95),
	{
		...entry("3", "yard", "bug", "seen", "The spec page loses my place after a reload", "Open a long spec, scroll to the plan, reload: it starts at the top again.", { name: "Hannah Meyer", email: "hannah@northport.dev" }, "/northport/w/asset-library/c/bulk-select", 60 * 5, { appVersion: "0.31.0", viewport: { w: 1440, h: 900 } }),
		status: "done" as const,
		statusBy: { id: "usr_demo", name: "Alex Kim", project: { id: "keep-scroll-position", title: "Keep the scroll position of a spec" } },
		statusAt: new Date(Date.now() - 60 * 3 * 60_000).toISOString(),
		made: [made("prototype", "blk_demo_prototype", "The spec page loses my place after a reload", 60 * 4, "Board 1"), made("project", "keep-scroll-position", "Keep the scroll position of a spec", 60 * 3)],
	},
	{ ...entry("4", "form", "other", "seen", "Thanks for the keyboard shortcuts", "", { name: "Jo", email: null }, null, 60 * 26), statusBy: { id: "usr_demo2", name: "Hannah Meyer", project: null }, statusAt: new Date(Date.now() - 60 * 20 * 60_000).toISOString() },
];

const FORM = { id: "fbf_demo", slug: "asset-library", title: "Asset library feedback", description: "Tell us what is missing or what went wrong.", published: true, email: "optional", publicUrl: "https://api.useyard.app/feedback/asset-library", submitUrl: "https://api.useyard.app/v1/feedback-forms/asset-library" };

export const DEMO_FEEDBACK_MOCKS = [
	{ path: "^/v1/workspaces/[^/]+/feedback$", method: "GET" as const, body: { entries: ENTRIES, inbox: ENTRIES.length, archived: 7 } },
	{ path: "^/v1/workspaces/[^/]+/feedback/settings$", method: "GET" as const, body: { form: FORM, yardConnected: true } },
];

const item = (id: string, kind: "feature" | "bug" | "other", status: "new" | "seen" | "done", title: string, body: string, author: { name: string; email: string }, path: string, minutesAgo: number, entry: { id: string; made: ReturnType<typeof made>[] } | null) => ({
	id: `fb_demo${id}`,
	kind,
	title,
	body,
	author: { id: `usr_demo${id}`, ...author },
	workspaceId: null,
	chatId: null,
	messageId: null,
	status,
	archivedAt: null,
	context: { path, appVersion: "0.31.0", viewport: { w: 1440, h: 900 } },
	entry,
	createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

const ITEMS = [
	item("1", "feature", "new", "Let me reorder the tabs of a board", "Drag a tab left or right, as in a browser.", { name: "Sam Ortiz", email: "sam@northport.dev" }, "/northport/w/asset-library", 25, { id: "fbe_demo5", made: [] }),
	item("2", "bug", "seen", "The spec page loses my place after a reload", "Open a long spec, scroll to the plan, reload: it starts at the top again.", { name: "Hannah Meyer", email: "hannah@northport.dev" }, "/northport/w/asset-library/c/bulk-select", 60 * 5, { id: "fbe_demo3", made: ENTRIES[2]!.made }),
];

/** Admin, Feedback for the screenshots: the inbox, sent to a workspace as well (`connected`) or to none. */
export const demoAdminFeedbackMocks = (connected: boolean) => [
	{ path: "^/v1/admin/feedback$", method: "GET" as const, body: { feedback: connected ? ITEMS : ITEMS.map((f) => ({ ...f, entry: null })) } },
	{ path: "^/v1/admin/feedback/connection$", method: "GET" as const, body: { workspace: connected ? { id: "ws_demo_product", name: "Yard product", slug: "yard-product", orgSlug: "northport" } : null } },
];
