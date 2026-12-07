/**
 * The entities that live outside the store and have no adapter, as their changes reach `core.search` and the other
 * systems (`entities/systems.ts`, `entityChanged`): docs once their writing pauses (`doc-links.ts`), comments as
 * they are written, uploads as they land; and the backfill of what a workspace held before search, written straight
 * to `core.search`'s rows (`indexEntity`) so old rows do not flood the outbox.
 */
import { docPageText, docIds, readDocs } from "@yard/shared/canvas";
import { and, eq, isNull } from "drizzle-orm";
import { comment, commentThread, container, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { docTextListeners } from "./doc-links.ts";
import { entityChanged, entityRemoved, indexAdapted, indexEntity, type SearchRow } from "./entities/systems.ts";
import { subjectOfAnchor, syncCommentLinks } from "./links.ts";
import { noteActivity } from "./subscriptions.ts";
import type { Db } from "../db/client.ts";

let registered = false;

/** Docs are indexed with the text their links were read from. */
export function registerSearchIndexers(): void {
	if (registered) return;
	registered = true;
	docTextListeners.push((db, { workspaceId, docId, title, text }) => entityChanged({ db }, { workspaceId, id: `doc:${docId}`, event: "component.set", search: { title: title || "Untitled", body: text } }));
}

/** What search keeps of a comment: what it is on, its words and its author. */
async function commentRow(db: Db, input: { thread: typeof commentThread.$inferSelect; body: string; userId?: string | null }): Promise<SearchRow> {
	const [author] = input.userId ? await db.select({ name: user.name }).from(user).where(eq(user.id, input.userId)) : [];
	const anchor = input.thread.anchor;
	const title = anchor.kind === "entity" ? `Comment on ${anchor.label ?? anchor.ref}` : anchor.kind === "text" || anchor.kind === "diff" ? `Comment on “${anchor.quote.slice(0, 80)}”` : "Comment";
	return { title, body: input.body, by: author?.name ?? null };
}

const uploadRow = (input: { path: string; by?: string | null; text?: string | null }): SearchRow => ({ title: input.path.split("/").pop() ?? input.path, body: [input.path, input.text ?? ""].join("\n"), by: input.by ?? null });

/** A comment written or changed: its links, and its words for search. */
export async function commentWritten(db: Db, input: { thread: typeof commentThread.$inferSelect; commentId: string; body: string; userId?: string | null; backfill?: boolean }): Promise<void> {
	const subjectKey = subjectOfAnchor(input.thread.anchor, input.thread.containerId);
	// A new or changed comment is news on what it is on (a doc, a task, a project), for those who follow it.
	if (subjectKey && !input.backfill) await noteActivity(db, { workspaceId: input.thread.workspaceId, key: subjectKey, by: input.userId ?? null });
	await syncCommentLinks(db, { workspaceId: input.thread.workspaceId, commentId: input.commentId, subjectKey, body: input.body, userId: input.userId });
	const id = `comment:${input.commentId}`;
	const search = await commentRow(db, input);
	if (input.backfill) await indexEntity(db, input.thread.workspaceId, id, null, search);
	else await entityChanged({ db }, { workspaceId: input.thread.workspaceId, id, event: "component.set", search });
}

export async function commentRemoved(db: Db, workspaceId: string, commentId: string): Promise<void> {
	await entityRemoved({ db }, workspaceId, `comment:${commentId}`);
}

/** An upload landed in the workspace: found by its name. */
export async function uploadIndexed(db: Db, input: { workspaceId: string; path: string; by?: string | null; text?: string | null }): Promise<void> {
	await entityChanged({ db }, { workspaceId: input.workspaceId, id: `file:${input.path}`, event: "component.set", search: uploadRow(input) });
}

/**
 * Indexes what a workspace held before search: its projects and comments from the database; its docs from the
 * replica and its uploads from the runner, when the runner is there (skipped otherwise, and done on the next start).
 */
export async function backfillSearch(deps: Pick<AppDeps, "db" | "rooms" | "links">, workspaceId: string): Promise<{ docs: number; files: number; projects: number; comments: number }> {
	const { db } = deps;
	const out = { docs: 0, files: 0, projects: 0, comments: 0 };
	const [ws] = await db.select().from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) return out;
	for (const row of await db.select().from(container).where(eq(container.workspaceId, workspaceId))) {
		await indexEntity(db, workspaceId, `project:${row.id}`, null, { title: row.title, body: row.slug, updatedAt: row.updatedAt });
		out.projects++;
	}
	const comments = await db.select({ c: comment, t: commentThread }).from(comment).innerJoin(commentThread, eq(commentThread.id, comment.threadId)).where(and(eq(commentThread.workspaceId, workspaceId), isNull(comment.deletedAt)));
	for (const { c, t } of comments) {
		await commentWritten(db, { thread: t, commentId: c.id, body: c.body, userId: c.userId, backfill: true });
		out.comments++;
	}
	// Conversations and monitors are entities (`entities/adapters.ts`): found by their names.
	for (const kind of ["conversation", "monitor"]) await indexAdapted(db, workspaceId, kind);
	if (!ws.runnerId || !deps.links.isOnline(ws.runnerId)) return out;
	const pages = await deps.rooms.read(docIds.workspace(workspaceId), ws.runnerId, (doc) => readDocs(doc).map((meta) => ({ id: meta.id, title: meta.title ?? "", text: docPageText(doc, meta.id) })));
	for (const page of pages) {
		await indexEntity(db, workspaceId, `doc:${page.id}`, null, { title: page.title || "Untitled", body: page.text });
		out.docs++;
	}
	const listed = await deps.links.call(ws.runnerId, "git.files", { root: { workspaceId, scope: "workspace" } }, { timeoutMs: 60_000 });
	for (const file of listed.files) {
		const path = typeof file === "string" ? file : (file as { path: string }).path;
		if (!path.startsWith("uploads/")) continue;
		await indexEntity(db, workspaceId, `file:${path}`, null, uploadRow({ path }));
		out.files++;
	}
	return out;
}

const TEXT_FILE = /\.(md|markdown|txt|csv|tsv|json|ya?ml|toml|xml|html?|css|js|ts|tsx|jsx|svelte|py|rb|go|rs|java|kt|swift|c|h|cpp|sh|sql|log|ini|env)$/i;

/** A text file's words, up to 1 MB, for search; null for anything else. */
export function textOfUpload(path: string, bytes: Uint8Array): string | null {
	if (!TEXT_FILE.test(path) || bytes.length > 1024 * 1024) return null;
	const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
	return text.includes("\u0000") ? null : text;
}

/**
 * Backfills every workspace whose docs are not indexed yet, once at start and then every 10 minutes until each one
 * is done (a workspace whose runner is away waits for it).
 */
export function startSearchBackfill(deps: Pick<AppDeps, "db" | "rooms" | "links">, leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
	const done = new Set<string>();
	const pass = async () => {
		const rows = await deps.db.select({ id: workspace.id, runnerId: workspace.runnerId }).from(workspace);
		for (const row of rows) {
			if (done.has(row.id)) continue;
			try {
				const counts = await backfillSearch(deps, row.id);
				if (counts.docs > 0 || (row.runnerId && deps.links.isOnline(row.runnerId))) done.add(row.id);
			} catch (err) {
				console.error(JSON.stringify({ tag: "search_backfill_failed", workspaceId: row.id, error: String(err instanceof Error ? err.message : err) }));
			}
		}
	};
	const timer = setInterval(() => void leader("search-backfill", pass).catch(() => {}), 10 * 60_000);
	timer.unref?.();
	setTimeout(() => void leader("search-backfill", pass).catch(() => {}), 30_000).unref?.();
}
