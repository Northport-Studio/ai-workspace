import { notFound, randomToken, reportFollowUps, reportParts, RequestError, slugify } from "@yard/shared";
import { FEEDBACK_SLUG_PATTERN, type AddFeedbackLinkBody, type CreateFeedbackEntryBody, type FeedbackConnection, type FeedbackEntry, type FeedbackFrom, type FeedbackLink, type FeedbackForm, type FeedbackSource, type PublicFeedbackForm, type SaveFeedbackFormBody } from "@yard/shared/contract";
import { and, count, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import { canvasSheet, chat, container, feedback, feedbackEntry, feedbackForm, org, setting, task, user, workspace } from "../db/schema/index.ts";
import type { FeedbackMade } from "../db/schema/feedback.ts";
import { taskRef } from "./plan.ts";
import type { AppDeps } from "../deps.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type Need, requireWorkspace, type WorkspaceScope } from "./workspace-scope.ts";

/** Feedback with neither a title nor details: nothing to keep. */
export const feedbackEmpty = () => new RequestError(400, "feedback_empty", "Write a title or some details.");

/**
 * A workspace's feedback (docs/public/features/feedback-inbox.md): the entries, the hosted form, and the connection
 * that brings Yard's own in-app feedback into one workspace.
 */

type Deps = Pick<AppDeps, "db" | "env">;
export type EntryRow = typeof feedbackEntry.$inferSelect;
export type FormRow = typeof feedbackForm.$inferSelect;

/** Addresses under `/feedback/` that are not a form. */
const RESERVED_SLUGS = new Set(["assets", "api", "new", "admin"]);
export const isValidFeedbackSlug = (slug: string): boolean => FEEDBACK_SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.has(slug);

export const feedbackFormUrl = (apiUrl: string, slug: string): string => `${apiUrl}/feedback/${encodeURIComponent(slug)}`;

/**
 * What was made from these entries, as it is now: a project by its current title and address, and `removed` for a
 * project or a ticket that was deleted, or a prototype whose tab is gone. Answers one list per entry id.
 */
export async function madeOf(deps: Deps, rows: Pick<EntryRow, "id" | "made">[]): Promise<Map<string, FeedbackLink[]>> {
	const all = rows.flatMap((row) => row.made);
	const projectIds = [...new Set(all.filter((m) => m.kind === "project").map((m) => m.id))];
	const sheetIds = [...new Set(all.flatMap((m) => (m.kind === "prototype" && m.sheetId ? [m.sheetId] : [])))];
	const taskIds = [...new Set(all.filter((m) => m.kind === "task").map((m) => m.id))];
	const projects = new Map((projectIds.length ? await deps.db.select({ id: container.id, slug: container.slug, title: container.title }).from(container).where(inArray(container.id, projectIds)) : []).map((p) => [p.id, p]));
	const sheets = new Set((sheetIds.length ? await deps.db.select({ id: canvasSheet.id }).from(canvasSheet).where(inArray(canvasSheet.id, sheetIds)) : []).map((s) => s.id));
	const tasks = new Map((taskIds.length ? await deps.db.select({ id: task.id, number: task.number, title: task.title }).from(task).where(inArray(task.id, taskIds)) : []).map((row) => [row.id, row]));
	const link = (m: FeedbackMade): FeedbackLink => {
		const project = m.kind === "project" ? projects.get(m.id) : undefined;
		const ticket = m.kind === "task" ? tasks.get(m.id) : undefined;
		return {
			kind: m.kind,
			id: m.id,
			title: project?.title ?? ticket?.title ?? m.title,
			slug: project?.slug ?? null,
			ref: ticket ? taskRef(ticket.number) : null,
			sheetId: m.kind === "prototype" ? (m.sheetId ?? null) : null,
			by: { id: m.byId, name: m.byName },
			at: m.at,
			removed: m.kind === "project" ? !project : m.kind === "task" ? !ticket : !!m.sheetId && !sheets.has(m.sheetId),
		};
	};
	return new Map(rows.map((row) => [row.id, row.made.map(link)]));
}

/** The projects follow-ups came from, as they are now: by their title and address, and `removed` once deleted. */
async function fromOf(deps: Deps, rows: Pick<EntryRow, "id" | "source" | "fromProjectId" | "fromProjectTitle">[]): Promise<Map<string, FeedbackFrom>> {
	const ids = [...new Set(rows.flatMap((row) => (row.fromProjectId ? [row.fromProjectId] : [])))];
	const projects = new Map((ids.length ? await deps.db.select({ id: container.id, slug: container.slug, title: container.title }).from(container).where(inArray(container.id, ids)) : []).map((p) => [p.id, p]));
	const from = new Map<string, FeedbackFrom>();
	for (const row of rows) {
		if (row.source !== "project") continue;
		const project = row.fromProjectId ? projects.get(row.fromProjectId) : undefined;
		from.set(row.id, project ? { id: project.id, slug: project.slug, title: project.title, removed: false } : { id: null, slug: null, title: row.fromProjectTitle ?? "a project", removed: true });
	}
	return from;
}

export const entryDtos = async (deps: Deps, rows: EntryRow[]): Promise<FeedbackEntry[]> => {
	const made = await madeOf(deps, rows);
	const from = await fromOf(deps, rows);
	return rows.map((row) => entryShape(row, made.get(row.id) ?? [], from.get(row.id) ?? null));
};
export const entryDto = async (deps: Deps, row: EntryRow): Promise<FeedbackEntry> => (await entryDtos(deps, [row]))[0]!;

/** The project whose start marked the entry, by its title now; null when a person marked it. */
const statusProject = (row: EntryRow, made: FeedbackLink[]): { id: string; title: string } | null => {
	if (!row.statusProjectId) return null;
	const link = made.find((m) => m.kind === "project" && m.id === row.statusProjectId);
	return { id: row.statusProjectId, title: link?.title ?? "a project" };
};

const entryShape = (row: EntryRow, made: FeedbackLink[], from: FeedbackFrom | null): FeedbackEntry => ({
	id: row.id,
	source: row.source,
	kind: row.kind,
	title: row.title,
	body: row.body,
	name: row.authorName,
	email: row.authorEmail,
	page: row.page,
	status: row.status,
	statusBy: row.statusByName ? { id: row.statusById, name: row.statusByName, project: statusProject(row, made) } : null,
	statusAt: row.statusAt?.toISOString() ?? null,
	archivedAt: row.archivedAt?.toISOString() ?? null,
	context: row.context ?? null,
	made,
	from,
	createdAt: row.createdAt.toISOString(),
});

export const formDto = (deps: Deps, row: FormRow): FeedbackForm => ({
	id: row.id,
	slug: row.slug,
	title: row.title,
	description: row.description,
	published: row.published,
	email: row.emailField,
	publicUrl: feedbackFormUrl(deps.env.PUBLIC_API_URL, row.slug),
	submitUrl: `${deps.env.PUBLIC_API_URL}/v1/feedback-forms/${encodeURIComponent(row.slug)}`,
});

export const publicFormDto = (deps: Deps, row: FormRow): PublicFeedbackForm => ({ slug: row.slug, title: row.title, description: row.description, email: row.emailField, url: feedbackFormUrl(deps.env.PUBLIC_API_URL, row.slug) });

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

export async function listEntries(deps: Deps, workspaceId: string, archived: boolean): Promise<{ entries: FeedbackEntry[]; inbox: number; archived: number }> {
	const { db } = deps;
	const rows = await db
		.select()
		.from(feedbackEntry)
		.where(and(eq(feedbackEntry.workspaceId, workspaceId), archived ? isNotNull(feedbackEntry.archivedAt) : isNull(feedbackEntry.archivedAt)))
		.orderBy(desc(archived ? feedbackEntry.archivedAt : feedbackEntry.createdAt))
		.limit(500);
	const n = async (where: ReturnType<typeof isNull>) => (await db.select({ n: count() }).from(feedbackEntry).where(and(eq(feedbackEntry.workspaceId, workspaceId), where)))[0]?.n ?? 0;
	return { entries: await entryDtos(deps, rows), inbox: await n(isNull(feedbackEntry.archivedAt)), archived: await n(isNotNull(feedbackEntry.archivedAt)) };
}

export async function addEntry(deps: Deps, ws: { id: string; orgId: string }, source: FeedbackSource, body: CreateFeedbackEntryBody): Promise<EntryRow> {
	if (!body.title.trim() && !body.body.trim()) throw feedbackEmpty();
	const [row] = await deps.db
		.insert(feedbackEntry)
		.values({ orgId: ws.orgId, workspaceId: ws.id, source, kind: body.kind, title: body.title, body: body.body, authorName: body.name || null, authorEmail: body.email || null, page: body.page || null })
		.returning();
	return row!;
}

/** Who marks an entry: a person, or a person's project that was started from it (`projectId`). */
export interface StatusBy {
	id: string | null;
	name: string;
	projectId?: string | null;
}

/** Marks an entry, and the in-app feedback it mirrors: one item has one state, wherever it is worked on. */
export async function updateEntry(deps: Deps, row: EntryRow, change: { status?: EntryRow["status"]; archived?: boolean }, by: StatusBy | null): Promise<EntryRow> {
	return (await updateEntries(deps, [row], change, by))[0]!;
}

/**
 * The same change for several entries (they are rows already read through their workspace). A status that changes
 * records who changed it; marking an entry with the status it has keeps who did. Archiving keeps the time an entry
 * already archived was put away. Answers the rows as they are now, in the order given.
 */
export async function updateEntries(deps: Deps, rows: EntryRow[], change: { status?: EntryRow["status"]; archived?: boolean }, by: StatusBy | null): Promise<EntryRow[]> {
	const { db } = deps;
	if (rows.length === 0) return [];
	const now = new Date();
	const ids = rows.map((r) => r.id);
	const mirrored = (only: EntryRow[]) => only.flatMap((r) => (r.feedbackId ? [r.feedbackId] : []));
	if (change.status) {
		const changing = rows.filter((r) => r.status !== change.status);
		if (changing.length) {
			await db
				.update(feedbackEntry)
				.set({ status: change.status, statusById: by?.id ?? null, statusByName: by?.name ?? null, statusAt: now, statusProjectId: by?.projectId ?? null })
				.where(inArray(feedbackEntry.id, changing.map((r) => r.id)));
			const followers = mirrored(changing);
			if (followers.length) await db.update(feedback).set({ status: change.status }).where(inArray(feedback.id, followers));
		}
	}
	if (change.archived !== undefined) {
		const changing = rows.filter((r) => !!r.archivedAt !== change.archived);
		if (changing.length) {
			const archivedAt = change.archived ? now : null;
			await db.update(feedbackEntry).set({ archivedAt }).where(inArray(feedbackEntry.id, changing.map((r) => r.id)));
			const followers = mirrored(changing);
			if (followers.length) await db.update(feedback).set({ archivedAt }).where(inArray(feedback.id, followers));
		}
	}
	const next = new Map((await db.select().from(feedbackEntry).where(inArray(feedbackEntry.id, ids))).map((r) => [r.id, r]));
	return ids.flatMap((id) => next.get(id) ?? []);
}

/**
 * A project counts as started once it was set up and its agent has the work: not created to wait, and past setting up
 * (while a spec is drafted it is still `creating`, but its chat exists only once its worktrees were made).
 */
async function isStarted(deps: Deps, project: { id: string; status: string; unstarted: boolean }): Promise<boolean> {
	if (project.unstarted) return false;
	if (project.status !== "creating") return true;
	const [one] = await deps.db.select({ id: chat.id }).from(chat).where(eq(chat.containerId, project.id)).limit(1);
	return !!one;
}

/** The entries of the project's workspace that list it as made from them. */
const madeFrom = (project: { id: string; workspaceId: string }) => and(eq(feedbackEntry.workspaceId, project.workspaceId), sql`${feedbackEntry.made} @> ${JSON.stringify([{ kind: "project", id: project.id }])}::jsonb`);

/** Whether a project was made from feedback entries: its instructions then hold text anyone could send in a form. */
export async function madeFromFeedback(deps: Pick<Deps, "db">, project: { id: string; workspaceId: string }): Promise<boolean> {
	const [row] = await deps.db.select({ id: feedbackEntry.id }).from(feedbackEntry).where(madeFrom(project)).limit(1);
	return !!row;
}

/**
 * A project made from feedback was started and its worktrees were set up: the entries it was made from are in
 * progress, and follow the project from there (`markMergedFrom`). `by` is whoever started it. Entries in progress or
 * done already keep who marked them. Never fails what it follows.
 */
export async function markStartedFrom(deps: Deps, project: { id: string; workspaceId: string }, by: { id: string; name: string } | null): Promise<void> {
	try {
		const rows = await deps.db
			.select()
			.from(feedbackEntry)
			.where(and(madeFrom(project), inArray(feedbackEntry.status, ["new", "seen"])));
		await updateEntries(deps, rows, { status: "in_progress" }, { id: by?.id ?? null, name: by?.name ?? "Yard", projectId: project.id });
	} catch (err) {
		console.error(JSON.stringify({ tag: "feedback_progress_failed", containerId: project.id, error: String(err) }));
	}
}

/**
 * The project's pull requests are all merged: the entries it was made from are done, by that project, and archived.
 * Called when a merge completes the project, so an entry a person moves back afterwards stays where they put it.
 * Never fails what it follows.
 */
export async function markMergedFrom(deps: Deps, project: { id: string; workspaceId: string }, by: { id: string | null; name: string | null } | null): Promise<void> {
	try {
		const rows = await deps.db.select().from(feedbackEntry).where(madeFrom(project));
		const open = rows.filter((r) => r.status !== "done" || !r.archivedAt);
		await updateEntries(deps, open, { status: "done", archived: true }, { id: by?.id ?? null, name: by?.name ?? "Yard", projectId: project.id });
	} catch (err) {
		console.error(JSON.stringify({ tag: "feedback_done_failed", containerId: project.id, error: String(err) }));
	}
}

/** A follow-up as an entry of the inbox: its title and its text, within what an entry takes. */
const ENTRY_TITLE_MAX = 140;
const ENTRY_BODY_MAX = 5000;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * The follow-ups a project's report leaves open, each as an entry of its workspace's inbox (`source: project`) that
 * names the project. Adding them again adds nothing: one entry per follow-up title and project. Answers the entries of
 * the project's follow-ups, the ones just added and the ones that were there, by follow-up title.
 */
export async function addFollowUps(deps: Pick<Deps, "db">, project: Pick<typeof container.$inferSelect, "id" | "workspaceId" | "title" | "report" | "createdBy">): Promise<{ title: string; entryId: string }[]> {
	const { db } = deps;
	const items = project.report ? reportFollowUps(reportParts(project.report).body).items : [];
	if (!items.length) return [];
	const [ws] = await db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, project.workspaceId));
	if (!ws) return [];
	const [author] = project.createdBy ? await db.select({ name: user.name }).from(user).where(eq(user.id, project.createdBy)) : [];
	const values = items.map((item) => ({
		orgId: ws.orgId,
		workspaceId: project.workspaceId,
		source: "project" as const,
		kind: "feature" as const,
		title: clip(item.title, ENTRY_TITLE_MAX),
		body: clip(item.detail, ENTRY_BODY_MAX),
		authorName: author?.name ?? null,
		fromProjectId: project.id,
		fromProjectTitle: project.title,
	}));
	await db
		.insert(feedbackEntry)
		.values(values)
		.onConflictDoNothing({ target: [feedbackEntry.workspaceId, feedbackEntry.fromProjectId, feedbackEntry.title], where: sql`${feedbackEntry.source} = 'project'` });
	return followUpEntries(deps, project);
}

/** The entries made from a project's follow-ups, oldest first. */
export async function followUpEntries(deps: Pick<Deps, "db">, project: { id: string; workspaceId: string }): Promise<{ title: string; entryId: string }[]> {
	const rows = await deps.db
		.select({ id: feedbackEntry.id, title: feedbackEntry.title })
		.from(feedbackEntry)
		.where(and(eq(feedbackEntry.workspaceId, project.workspaceId), eq(feedbackEntry.source, "project"), eq(feedbackEntry.fromProjectId, project.id)))
		.orderBy(feedbackEntry.createdAt);
	return rows.map((row) => ({ title: row.title, entryId: row.id }));
}

/** How many things an entry lists as made from it; the oldest are dropped past this. */
const MADE_MAX = 50;

/**
 * Records a project, a prototype block or a ticket made from an entry, and marks a new entry seen: someone has read it.
 * The project and the ticket must be the entry's workspace's, the prototype's tab too. Naming the same thing twice keeps one.
 */
export async function addEntryLink(deps: Deps, row: EntryRow, body: AddFeedbackLinkBody, by: { id: string; name: string }): Promise<EntryRow> {
	const { db } = deps;
	let made: FeedbackMade;
	let started: string | null = null;
	if (body.kind === "project") {
		const [project] = await db.select({ id: container.id, title: container.title, status: container.status, unstarted: container.unstarted }).from(container).where(and(eq(container.id, body.id), eq(container.workspaceId, row.workspaceId)));
		if (!project) throw notFound("container_not_found");
		made = { kind: "project", id: project.id, title: project.title, byId: by.id, byName: by.name, at: new Date().toISOString() };
		// Linked after the project was already set up and started (`markStartedFrom` ran before the link was there): in progress.
		if (await isStarted(deps, project)) started = project.id;
	} else if (body.kind === "task") {
		const [ticket] = await db.select({ id: task.id, title: task.title }).from(task).where(and(eq(task.id, body.id), eq(task.workspaceId, row.workspaceId)));
		if (!ticket) throw notFound("task_not_found");
		made = { kind: "task", id: ticket.id, title: ticket.title, byId: by.id, byName: by.name, at: new Date().toISOString() };
	} else {
		// The workspace's own document has no row; any other must be one of the entry's workspace.
		const [place] = body.sheetId ? await db.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.id, body.sheetId), eq(canvasSheet.workspaceId, row.workspaceId))) : [];
		if (body.sheetId && !place) throw notFound("sheet_not_found");
		made = { kind: "prototype", id: body.id, title: body.title || "Prototype", sheetId: body.sheetId, byId: by.id, byName: by.name, at: new Date().toISOString() };
	}
	if (row.made.some((m) => m.kind === made.kind && m.id === made.id)) return row;
	// Appended in one statement, so two people acting on the same entry both stay on the list.
	const [next] = await db
		.update(feedbackEntry)
		.set({ made: sql`(select coalesce(jsonb_agg(m.v order by m.n), '[]'::jsonb) from (select v, n from jsonb_array_elements(${feedbackEntry.made} || ${JSON.stringify([made])}::jsonb) with ordinality as e(v, n) order by n desc limit ${MADE_MAX}) m)` })
		.where(eq(feedbackEntry.id, row.id))
		.returning();
	if (started && (next!.status === "new" || next!.status === "seen")) return updateEntry(deps, next!, { status: "in_progress" }, { ...by, projectId: started });
	return next!.status === "new" ? updateEntry(deps, next!, { status: "seen" }, by) : next!;
}

/** The other direction: an instance admin marked the in-app feedback in the admin inbox. */
export async function followFeedback(deps: Deps, feedbackId: string, set: { status?: EntryRow["status"]; archivedAt?: Date | null }, by: StatusBy): Promise<void> {
	if (set.status === undefined && set.archivedAt === undefined) return;
	const { db } = deps;
	if (set.status) await db.update(feedbackEntry).set({ status: set.status, statusById: by.id, statusByName: by.name, statusAt: new Date(), statusProjectId: null }).where(and(eq(feedbackEntry.feedbackId, feedbackId), ne(feedbackEntry.status, set.status)));
	if (set.archivedAt !== undefined) await db.update(feedbackEntry).set({ archivedAt: set.archivedAt }).where(eq(feedbackEntry.feedbackId, feedbackId));
}

/** An entry through its workspace, read from the row: no access answers like an entry that does not exist. */
export async function requireEntry(c: Context<AppEnv>, id: string, need: Need = "view"): Promise<{ entry: EntryRow; scope: WorkspaceScope }> {
	requireAuth(c);
	const [entry] = await c.get("deps").db.select().from(feedbackEntry).where(eq(feedbackEntry.id, id));
	if (!entry) throw notFound("feedback_not_found");
	try {
		return { entry, scope: await requireWorkspace(c, entry.workspaceId, need) };
	} catch (err) {
		if ((err as { status?: number }).status === 404) throw notFound("feedback_not_found");
		throw err;
	}
}

// ---------------------------------------------------------------------------
// The hosted form
// ---------------------------------------------------------------------------

export async function formOf(deps: Deps, workspaceId: string): Promise<FormRow | null> {
	const [row] = await deps.db.select().from(feedbackForm).where(eq(feedbackForm.workspaceId, workspaceId));
	return row ?? null;
}

/** A published form by slug; anything else (unknown, unpublished) is the same 404. */
export async function publishedForm(deps: Deps, slug: string): Promise<FormRow> {
	const [row] = await deps.db.select().from(feedbackForm).where(and(eq(feedbackForm.slug, slug), eq(feedbackForm.published, true)));
	if (!row) throw notFound("feedback_form_not_found");
	return row;
}

async function checkSlug(deps: Deps, slug: string, exceptId?: string): Promise<void> {
	if (!isValidFeedbackSlug(slug)) throw new RequestError(400, "invalid_slug", "Use lowercase letters, digits and dashes; this one is reserved or malformed.");
	const [taken] = await deps.db.select({ id: feedbackForm.id }).from(feedbackForm).where(eq(feedbackForm.slug, slug));
	if (taken && taken.id !== exceptId) throw new RequestError(409, "slug_taken", "Another feedback form already uses this address.");
}

/** Creates the workspace's form on the first save (unpublished unless asked), and changes it after that. */
export async function saveForm(deps: Deps, ws: { id: string; orgId: string; name: string }, body: SaveFeedbackFormBody, userId: string): Promise<FormRow> {
	const { db } = deps;
	const existing = await formOf(deps, ws.id);
	if (existing) {
		if (body.slug && body.slug !== existing.slug) await checkSlug(deps, body.slug, existing.id);
		const [row] = await db
			.update(feedbackForm)
			.set({ title: body.title ?? existing.title, slug: body.slug ?? existing.slug, description: body.description === undefined ? existing.description : body.description || null, published: body.published ?? existing.published, emailField: body.email ?? existing.emailField })
			.where(eq(feedbackForm.id, existing.id))
			.returning();
		return row!;
	}
	let slug = body.slug;
	if (slug) await checkSlug(deps, slug);
	else {
		const base = slugify(ws.name, 40) || "feedback";
		slug = isValidFeedbackSlug(base) ? base : `${base}-feedback`;
		const [taken] = await db.select({ id: feedbackForm.id }).from(feedbackForm).where(eq(feedbackForm.slug, slug));
		if (taken) slug = `${slug.slice(0, 40)}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
	}
	const [row] = await db
		.insert(feedbackForm)
		.values({ orgId: ws.orgId, workspaceId: ws.id, slug, title: body.title ?? `${ws.name} feedback`, description: body.description || null, published: body.published ?? false, emailField: body.email ?? "optional", createdBy: userId })
		.returning();
	return row!;
}

// ---------------------------------------------------------------------------
// Yard's own in-app feedback, connected to one workspace
// ---------------------------------------------------------------------------

/** The `setting` key that names the workspace Yard's in-app feedback also goes to. */
export const FEEDBACK_WORKSPACE_KEY = "feedback.workspaceId";

/** The connected workspace; null when none is set or it has been deleted since. */
export async function connectedWorkspace(deps: Deps): Promise<{ id: string; orgId: string; name: string; slug: string; orgSlug: string } | null> {
	const [row] = await deps.db.select({ value: setting.value }).from(setting).where(eq(setting.key, FEEDBACK_WORKSPACE_KEY));
	if (typeof row?.value !== "string") return null;
	const [ws] = await deps.db.select({ id: workspace.id, orgId: workspace.orgId, name: workspace.name, slug: workspace.slug, orgSlug: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.value));
	return ws ?? null;
}

export async function connectionDto(deps: Deps): Promise<FeedbackConnection> {
	const ws = await connectedWorkspace(deps);
	return { workspace: ws ? { id: ws.id, name: ws.name, slug: ws.slug, orgSlug: ws.orgSlug } : null };
}

type Author = { name: string; email: string } | null;

const mirror = (ws: { id: string; orgId: string }, row: typeof feedback.$inferSelect, author: Author): typeof feedbackEntry.$inferInsert => ({
	orgId: ws.orgId,
	workspaceId: ws.id,
	source: "yard",
	kind: row.kind,
	title: row.title,
	body: row.body,
	authorName: author?.name ?? null,
	authorEmail: author?.email ?? null,
	page: row.context?.path ?? null,
	status: row.status,
	archivedAt: row.archivedAt,
	feedbackId: row.id,
	context: row.context ?? null,
	createdAt: row.createdAt,
});

/** Copies one in-app feedback into the connected workspace, if there is one. Never fails the send it follows. */
export async function mirrorFeedback(deps: Deps, row: typeof feedback.$inferSelect, author: Author): Promise<void> {
	try {
		const ws = await connectedWorkspace(deps);
		if (ws) await deps.db.insert(feedbackEntry).values(mirror(ws, row, author)).onConflictDoNothing();
	} catch (err) {
		console.error(JSON.stringify({ tag: "feedback_mirror_failed", error: String(err) }));
	}
}

/**
 * Sets (or clears) the connected workspace. Connecting brings what is in the admin inbox along, so the work can
 * move over in one step; what is archived there stays there. Returns how many entries were brought in.
 */
export async function connectWorkspace(deps: Deps, ws: { id: string; orgId: string } | null): Promise<number> {
	const { db } = deps;
	if (!ws) {
		await db.delete(setting).where(eq(setting.key, FEEDBACK_WORKSPACE_KEY));
		return 0;
	}
	await db.insert(setting).values({ key: FEEDBACK_WORKSPACE_KEY, value: ws.id }).onConflictDoUpdate({ target: setting.key, set: { value: ws.id, updatedAt: new Date() } });
	const rows = await db.select({ f: feedback, author: { name: user.name, email: user.email } }).from(feedback).leftJoin(user, eq(user.id, feedback.userId)).where(isNull(feedback.archivedAt)).orderBy(desc(feedback.createdAt)).limit(500);
	if (rows.length === 0) return 0;
	const added = await db
		.insert(feedbackEntry)
		.values(rows.map(({ f, author }) => mirror(ws, f, author?.email ? author : null)))
		.onConflictDoNothing()
		.returning({ id: feedbackEntry.id });
	return added.length;
}
