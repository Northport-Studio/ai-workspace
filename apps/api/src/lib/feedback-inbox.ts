import { notFound, randomToken, RequestError, slugify } from "@yard/shared";
import { FEEDBACK_SLUG_PATTERN, type CreateFeedbackEntryBody, type FeedbackConnection, type FeedbackEntry, type FeedbackForm, type FeedbackSource, type PublicFeedbackForm, type SaveFeedbackFormBody } from "@yard/shared/contract";
import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../app.ts";
import { feedback, feedbackEntry, feedbackForm, org, setting, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireAuth } from "../middleware/auth.ts";
import { type Need, requireWorkspace, type WorkspaceScope } from "./workspace-scope.ts";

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

export const entryDto = (row: EntryRow): FeedbackEntry => ({
	id: row.id,
	source: row.source,
	kind: row.kind,
	title: row.title,
	body: row.body,
	name: row.authorName,
	email: row.authorEmail,
	page: row.page,
	status: row.status,
	archivedAt: row.archivedAt?.toISOString() ?? null,
	context: row.context ?? null,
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
	return { entries: rows.map(entryDto), inbox: await n(isNull(feedbackEntry.archivedAt)), archived: await n(isNotNull(feedbackEntry.archivedAt)) };
}

export async function addEntry(deps: Deps, ws: { id: string; orgId: string }, source: FeedbackSource, body: CreateFeedbackEntryBody): Promise<EntryRow> {
	const [row] = await deps.db
		.insert(feedbackEntry)
		.values({ orgId: ws.orgId, workspaceId: ws.id, source, kind: body.kind, title: body.title, body: body.body, authorName: body.name || null, authorEmail: body.email || null, page: body.page || null })
		.returning();
	return row!;
}

/** Marks an entry, and the in-app feedback it mirrors: one item has one state, wherever it is worked on. */
export async function updateEntry(deps: Deps, row: EntryRow, change: { status?: EntryRow["status"]; archived?: boolean }): Promise<EntryRow> {
	const set = { ...(change.status ? { status: change.status } : {}), ...(change.archived !== undefined ? { archivedAt: change.archived ? new Date() : null } : {}) };
	const [next] = await deps.db.update(feedbackEntry).set(set).where(eq(feedbackEntry.id, row.id)).returning();
	if (row.feedbackId) await deps.db.update(feedback).set(set).where(eq(feedback.id, row.feedbackId));
	return next!;
}

/** The other direction: an instance admin marked the in-app feedback in the admin inbox. */
export async function followFeedback(deps: Deps, feedbackId: string, set: { status?: EntryRow["status"]; archivedAt?: Date | null }): Promise<void> {
	if (set.status === undefined && set.archivedAt === undefined) return;
	await deps.db.update(feedbackEntry).set(set).where(eq(feedbackEntry.feedbackId, feedbackId));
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
