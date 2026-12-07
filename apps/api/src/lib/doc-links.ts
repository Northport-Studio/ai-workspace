import { docPageText, parseDocId, readDocs } from "@yard/shared/canvas";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { entityActivity, user } from "../db/schema/index.ts";
import { linksGone, syncLinks } from "./links.ts";
import { unindex } from "./search.ts";
import { follow, noteActivity } from "./subscriptions.ts";

/** How long a doc's writing must pause before its links (and its search text) are written. */
export const DOC_LINKS_MS = 2_000;

/** A doc's page text, as it was last saved: the search index (`search.ts`) reads it from here. */
export type DocTextListener = (db: AppDeps["db"], input: { workspaceId: string; docId: string; title: string; text: string; runnerId: string }) => Promise<void> | void;

/** Who else reads a doc's text once its writing pauses (the search index). */
export const docTextListeners: DocTextListener[] = [];

/**
 * Writes the links a workspace's docs make (`doc:<id>` → what each page references), once their writing pauses: a
 * reference added is a link, one removed is gone. A doc deleted drops what it wrote.
 */
export function registerDocLinkWriter(deps: Pick<AppDeps, "db" | "rooms"> & Partial<Pick<AppDeps, "broker">>, listeners: DocTextListener[]): { flush(docId: string, runnerId: string): Promise<void> } {
	const pending = new Map<string, ReturnType<typeof setTimeout>>();
	const known = new Map<string, Set<string>>();
	/** Who wrote in a room since its last flush: the last one is the change's author. */
	const editors = new Map<string, string>();

	const flush = async (roomId: string, runnerId: string) => {
		const editor = editors.get(roomId) ?? null;
		editors.delete(roomId);
		const ref = parseDocId(roomId);
		if (!ref || ref.container) return;
		const pages = await deps.rooms.read(roomId, runnerId, (doc) => readDocs(doc).map((meta) => ({ id: meta.id, title: meta.title ?? "", text: docPageText(doc, meta.id), byId: meta.byId })));
		const now = new Set(pages.map((page) => page.id));
		for (const gone of known.get(roomId) ?? []) {
			if (now.has(gone)) continue;
			await linksGone(deps.db, ref.workspaceId, `doc:${gone}`);
			// Deleted: no longer found, nor listed as an entity.
			await unindex(deps.db, ref.workspaceId, `doc:${gone}`);
		}
		known.set(roomId, now);
		for (const page of pages) {
			const key = `doc:${page.id}`;
			const targets = referencesOfMarkdown(page.text).map((r) => ({ key: entityKey(r) }));
			await syncLinks(deps.db, { workspaceId: ref.workspaceId, originKey: key, fromKey: key, targets, userId: editor });
			for (const listener of listeners) await listener(deps.db, { workspaceId: ref.workspaceId, docId: page.id, title: page.title, text: page.text, runnerId });
		}
		await noteDocActivity(deps, ref.workspaceId, pages, editor);
	};

	deps.rooms.changed.push((roomId, runnerId, userId) => {
		const ref = parseDocId(roomId);
		if (!ref || ref.container) return;
		if (userId) editors.set(roomId, userId);
		clearTimeout(pending.get(roomId));
		const timer = setTimeout(() => {
			pending.delete(roomId);
			void flush(roomId, runnerId).catch((err) => console.error(JSON.stringify({ tag: "doc_links_failed", roomId, error: String(err instanceof Error ? err.message : err) })));
		}, DOC_LINKS_MS);
		timer.unref?.();
		pending.set(roomId, timer);
	});
	return { flush };
}

/**
 * Read state of a room's docs once its writing pauses: the one who made a doc follows it, and a doc whose words
 * changed since the last flush is news for those who follow it (by `editor`, the last person who wrote in the room).
 * A doc seen for the first time is only recorded: nothing about it is new to anyone yet.
 */
async function noteDocActivity(deps: Pick<AppDeps, "db"> & Partial<Pick<AppDeps, "broker">>, workspaceId: string, pages: { id: string; title: string; text: string; byId?: string }[], editor: string | null): Promise<void> {
	if (!pages.length) return;
	const { db } = deps;
	const keys = pages.map((page) => `doc:${page.id}`);
	const makers = [...new Set(pages.map((page) => page.byId).filter((id): id is string => !!id))];
	const people = new Set(makers.length ? (await db.select({ id: user.id }).from(user).where(inArray(user.id, makers))).map((row) => row.id) : []);
	const seen = new Map((await db.select({ key: entityActivity.entityKey, signature: entityActivity.signature }).from(entityActivity).where(and(eq(entityActivity.workspaceId, workspaceId), inArray(entityActivity.entityKey, keys)))).map((row) => [row.key, row.signature]));
	const changed: string[] = [];
	for (const page of pages) {
		const key = `doc:${page.id}`;
		if (page.byId && people.has(page.byId)) await follow(db, { workspaceId, userId: page.byId, key, reason: "owner", seen: true });
		const signature = createHash("sha256").update(`${page.title}\n${page.text}`).digest("base64url").slice(0, 32);
		if (!seen.has(key)) {
			await db.insert(entityActivity).values({ workspaceId, entityKey: key, changedAt: new Date(0), changedBy: null, signature }).onConflictDoNothing();
			continue;
		}
		if (seen.get(key) === signature) continue;
		if (await noteActivity(db, { workspaceId, key, by: editor, signature })) changed.push(key);
	}
	if (changed.length) deps.broker?.publish(`ws:${workspaceId}`, "unread.changed", { workspaceId, keys: changed });
}
