/* Fixtures for the Feedback mod's page in the catalog (O37): entries of each source and state, and the hosted form. */
import type { FeedbackEntry, FeedbackForm } from "../../../../../../mods/feedback/lib/inbox.svelte.ts";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const entry = (e: Partial<FeedbackEntry> & Pick<FeedbackEntry, "id" | "title">): FeedbackEntry =>
	({
		source: "form",
		kind: "other",
		body: "",
		name: null,
		email: null,
		page: null,
		status: "new",
		statusBy: null,
		statusAt: null,
		archivedAt: null,
		context: null,
		made: [],
		from: null,
		createdAt: ago(12),
		...e,
	}) as FeedbackEntry;

export const FORM: FeedbackForm = {
	id: "ff_1",
	slug: "atlas-app",
	title: "Tell us about Atlas",
	description: "Ideas, problems, anything. We read every one.",
	published: true,
	email: "optional",
	publicUrl: "https://yard.example.com/feedback/atlas-app",
	submitUrl: "https://yard.example.com/v1/feedback-forms/atlas-app",
};
/** The same form before it is published. */
export const DRAFT_FORM = { ...FORM, published: false } as FeedbackForm;

export const ENTRIES: FeedbackEntry[] = [
	entry({
		id: "fe_1",
		kind: "bug",
		title: "Export fails over 10 MB",
		body: "Exporting a board with many images stops at 90% and the file never downloads. Happens in Firefox and Safari.",
		name: "Maja Lind",
		email: "maja@northwind.dev",
		page: "/exports",
		createdAt: ago(12),
	}),
	entry({
		id: "fe_2",
		source: "api",
		kind: "feature",
		title: "Dark mode for the shared boards",
		body: "People who open a shared link at night get a white page.",
		email: "sam@example.com",
		status: "in_progress",
		statusBy: { id: "u_1", name: "Ada", project: { id: "c_1", title: "Dark shared boards" } },
		statusAt: ago(90),
		made: [{ kind: "project", id: "c_1", title: "Dark shared boards", slug: "dark-shared-boards", ref: null, sheetId: null, by: { id: "u_1", name: "Ada" }, at: ago(90), removed: false }],
		createdAt: ago(180),
	}),
	entry({
		id: "fe_3",
		source: "yard",
		title: "The sidebar jumps when a project finishes",
		name: "Rui Costa",
		status: "seen",
		statusBy: { id: "u_2", name: "Lee", project: null },
		statusAt: ago(300),
		context: { appVersion: "0.42.1", viewport: { w: 1440, h: 900 } } as unknown as FeedbackEntry["context"],
		createdAt: ago(60 * 26),
	}),
	entry({
		id: "fe_4",
		source: "project",
		kind: "other",
		title: "Add a retry to the image upload",
		body: "Left open by the report: uploads over a slow link fail once and are not tried again.",
		from: { id: "c_9", slug: "faster-uploads", title: "Faster uploads", removed: false },
		createdAt: ago(60 * 50),
	}),
	entry({
		id: "fe_5",
		kind: "feature",
		title: "Keyboard shortcut to archive",
		name: "Noor",
		status: "done",
		statusBy: { id: null, name: "Ada", project: { id: "c_3", title: "Inbox shortcuts" } },
		statusAt: ago(60 * 72),
		made: [
			{ kind: "task", id: "t_1", title: "Archive with E", slug: null, ref: "T-42", sheetId: null, by: { id: "u_1", name: "Ada" }, at: ago(60 * 80), removed: false },
			{ kind: "prototype", id: "b_7", title: "Shortcut sheet", slug: null, ref: null, sheetId: null, by: null, at: ago(60 * 79), removed: true },
		],
		createdAt: ago(60 * 96),
	}),
];
