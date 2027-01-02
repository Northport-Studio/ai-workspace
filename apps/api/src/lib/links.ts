import { isSubscribableKey, kindOfKey, type CommentAnchor, type EntityLinkDto, type LinkRelation, type LinksDto } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, eq, inArray, notInArray, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { entityLink, searchDocument, user } from "../db/schema/index.ts";

import { dropObjectLinksOf, objectGone, replaceObjectLinks } from "./objects.ts";
import { follow, noteActivity } from "./subscriptions.ts";

/** The object registry (DM14) is written beside `entity_link`; a failure there never fails the write it follows. */
async function mirror(tag: string, run: () => Promise<void>): Promise<void> {
	try {
		await run();
	} catch (err) {
		console.error(JSON.stringify({ tag: "object_link_mirror_failed", op: tag, error: String(err) }));
	}
}

type LinkRow = typeof entityLink.$inferSelect;

/** One target of a writer: what the origin now links to, and how. */
export interface LinkTarget {
	key: string;
	relation?: LinkRelation;
	quote?: string | null;
}

/**
 * Replaces what one origin links to (a doc's references on save, a message's mentions, a comment's): links it no
 * longer makes go, new ones are added, the rest stay as they were. `attached` links are never touched here: only
 * Detach removes them.
 */
export async function syncLinks(db: Db, input: { workspaceId: string; originKey: string; fromKey: string; targets: LinkTarget[]; userId?: string | null }): Promise<{ added: number; removed: number }> {
	const wanted = new Map<string, LinkTarget>();
	for (const target of input.targets) {
		if (!target.key || target.key === input.fromKey || !kindOfKey(target.key)) continue;
		wanted.set(`${target.relation ?? "mentions"}|${target.key}`, target);
	}
	const existing = await db
		.select({ id: entityLink.id, toKey: entityLink.toKey, relation: entityLink.relation, fromKey: entityLink.fromKey, quote: entityLink.quote })
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, input.workspaceId), eq(entityLink.originKey, input.originKey), notInArray(entityLink.relation, ["attached"])));
	const stale = existing.filter((row) => row.fromKey !== input.fromKey || !wanted.has(`${row.relation}|${row.toKey}`));
	if (stale.length) await db.delete(entityLink).where(inArray(entityLink.id, stale.map((row) => row.id)));
	const kept = existing.filter((row) => row.fromKey === input.fromKey);
	const have = new Set(kept.map((row) => `${row.relation}|${row.toKey}`));
	// A link that stays but now quotes another passage (an edited message, a doc's comment) keeps the new one.
	for (const row of kept) {
		const target = wanted.get(`${row.relation}|${row.toKey}`);
		if (target && target.quote !== undefined && (target.quote ?? null) !== row.quote) await db.update(entityLink).set({ quote: target.quote ?? null }).where(eq(entityLink.id, row.id));
	}
	const fresh = [...wanted.entries()].filter(([k]) => !have.has(k)).map(([, target]) => target);
	if (fresh.length) {
		await db
			.insert(entityLink)
			.values(fresh.map((target) => ({ workspaceId: input.workspaceId, fromKey: input.fromKey, fromKind: kindOfKey(input.fromKey), toKey: target.key, toKind: kindOfKey(target.key), relation: target.relation ?? "mentions", originKey: input.originKey, quote: target.quote ?? null, createdBy: input.userId ?? null })))
			.onConflictDoNothing();
		await followFreshLinks(db, input, fresh);
	}
	// Always, not only on a change here: an end that had no object yet (a task before its item) is caught up.
	await mirror("sync", () =>
		replaceObjectLinks(db, { projectId: input.workspaceId, originKey: input.originKey, fromKey: input.fromKey, targets: [...wanted.values()].map((t) => ({ key: t.key, relation: t.relation ?? "mentions", quote: t.quote ?? null })), userId: input.userId }),
	);
	return { added: fresh.length, removed: stale.length };
}

/**
 * New links feed read state: a person mentioned in a doc, task, cycle or project follows it (`mentioned`), and a
 * followed thing that something new links to has changed.
 */
async function followFreshLinks(db: Db, input: { workspaceId: string; fromKey: string; userId?: string | null }, fresh: LinkTarget[]): Promise<void> {
	const people = fresh.filter((t) => t.key.startsWith("person:")).map((t) => t.key.slice("person:".length)).filter((id) => id !== input.userId);
	if (people.length && isSubscribableKey(input.fromKey)) {
		const known = await db.select({ id: user.id }).from(user).where(inArray(user.id, people));
		for (const { id } of known) await follow(db, { workspaceId: input.workspaceId, userId: id, key: input.fromKey, reason: "mentioned" });
	}
	for (const target of fresh) if (isSubscribableKey(target.key)) await noteActivity(db, { workspaceId: input.workspaceId, key: target.key, by: input.userId ?? null });
}

/** Removes everything an origin wrote (a comment that lost its subject). */
export async function dropLinksOf(db: Db, workspaceId: string, originKey: string): Promise<void> {
	await db.delete(entityLink).where(and(eq(entityLink.workspaceId, workspaceId), eq(entityLink.originKey, originKey)));
	await mirror("drop", () => dropObjectLinksOf(db, workspaceId, originKey));
}

/**
 * A thing was deleted: every link it is on goes, what it wrote and what points at it, so no panel lists a dead end.
 * A mention still in some text is written again when that text is next saved.
 */
export async function linksGone(db: Db, workspaceId: string, key: string): Promise<void> {
	await db.delete(entityLink).where(and(eq(entityLink.workspaceId, workspaceId), or(eq(entityLink.originKey, key), eq(entityLink.fromKey, key), eq(entityLink.toKey, key))));
	// The object stays, marked gone, so its backlinks can say so; what it wrote goes.
	await mirror("gone", async () => {
		await dropObjectLinksOf(db, workspaceId, key);
		await objectGone(db, workspaceId, key);
	});
}


/**
 * Which keys of one kind a person may open. Everything in a workspace is open to its members (`docs/security.md`),
 * except what is private: conversations register a guard here. A kind with no guard is open.
 */
export type LinkGuard = (db: Db, input: { workspaceId: string; userId: string; keys: string[] }) => Promise<Set<string>>;
/**
 * The calendar is gone, its entries' rows and links are kept (a later cleanup drops them): an entry could be private
 * to its owner, so nobody is shown a link to or from one.
 */
const guards = new Map<string, LinkGuard>([["calendar-entry", async () => new Set<string>()]]);

export function registerLinkGuard(kinds: string[], guard: LinkGuard): void {
	for (const kind of kinds) guards.set(kind, guard);
}

/** The keys of `keys` the person may open. */
export async function visibleKeys(db: Db, workspaceId: string, userId: string, keys: Iterable<string>): Promise<Set<string>> {
	const byKind = new Map<string, string[]>();
	for (const key of new Set(keys)) {
		const kind = kindOfKey(key);
		byKind.set(kind, [...(byKind.get(kind) ?? []), key]);
	}
	const out = new Set<string>();
	for (const [kind, list] of byKind) {
		const guard = guards.get(kind);
		if (!guard) {
			for (const key of list) out.add(key);
			continue;
		}
		for (const key of await guard(db, { workspaceId, userId, keys: list })) out.add(key);
	}
	return out;
}

function linkDto(row: LinkRow, names: Map<string, string>): EntityLinkDto {
	return {
		id: row.id,
		from: { key: row.fromKey, kind: row.fromKind },
		to: { key: row.toKey, kind: row.toKind },
		relation: row.relation,
		origin: row.originKey,
		quote: row.quote,
		createdBy: row.createdBy ? { id: row.createdBy, name: names.get(row.createdBy) ?? "Someone" } : null,
		createdAt: row.createdAt.toISOString(),
	};
}

/**
 * What links from `key` and to it, as `userId` may see it: a link is listed only when the person may open the other
 * end and the place it was made (a private conversation's mention of a doc shows on the doc only to who may see
 * the conversation).
 */
export async function linksOf(db: Db, workspaceId: string, userId: string, key: string): Promise<LinksDto> {
	const rows = await db
		.select()
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, workspaceId), or(eq(entityLink.fromKey, key), eq(entityLink.toKey, key))))
		.limit(2000);
	const ends = new Set<string>();
	for (const row of rows) {
		ends.add(row.fromKey === key ? row.toKey : row.fromKey);
		ends.add(row.originKey);
	}
	const visible = await visibleKeys(db, workspaceId, userId, [...ends, key]);
	if (!visible.has(key)) return { key, outgoing: [], incoming: [], attached: [], titles: {} };
	const shown = rows.filter((row) => visible.has(row.fromKey === key ? row.toKey : row.fromKey) && visible.has(row.originKey));
	const authorIds = [...new Set(shown.map((row) => row.createdBy).filter((id): id is string => !!id))];
	const names = new Map((authorIds.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, authorIds)) : []).map((u) => [u.id, u.name]));
	const others = [...new Set(shown.map((row) => (row.fromKey === key ? row.toKey : row.fromKey)))];
	const titled = others.length
		? await db
				.select({ key: searchDocument.entityKey, title: searchDocument.title })
				.from(searchDocument)
				.where(and(eq(searchDocument.workspaceId, workspaceId), inArray(searchDocument.entityKey, others)))
		: [];
	const dto = (row: LinkRow) => linkDto(row, names);
	return {
		key,
		outgoing: shown.filter((row) => row.fromKey === key && row.relation !== "attached").map(dto),
		incoming: shown.filter((row) => row.toKey === key && row.relation !== "attached").map(dto),
		attached: shown.filter((row) => row.relation === "attached").map(dto),
		titles: Object.fromEntries(titled.filter((row) => row.title).map((row) => [row.key, row.title])),
	};
}

/** Counts of links per key (Files rows show it): both directions, as `userId` may see them. */
export async function linkCounts(db: Db, workspaceId: string, userId: string, keys: string[]): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	if (!keys.length) return out;
	const rows = await db
		.select({ fromKey: entityLink.fromKey, toKey: entityLink.toKey, originKey: entityLink.originKey })
		.from(entityLink)
		.where(and(eq(entityLink.workspaceId, workspaceId), or(inArray(entityLink.fromKey, keys), inArray(entityLink.toKey, keys))));
	const visible = await visibleKeys(db, workspaceId, userId, rows.flatMap((row) => [row.fromKey, row.toKey, row.originKey]));
	const wanted = new Set(keys);
	for (const row of rows) {
		if (!visible.has(row.fromKey) || !visible.has(row.toKey) || !visible.has(row.originKey)) continue;
		for (const end of [row.fromKey, row.toKey]) if (wanted.has(end)) out.set(end, (out.get(end) ?? 0) + 1);
	}
	return out;
}

/** The key of what a comment thread is on: the passage's doc, the block, the diff's file, or the entity itself. */
export function subjectOfAnchor(anchor: CommentAnchor, containerId: string | null): string | null {
	switch (anchor.kind) {
		case "entity":
			return anchor.ref;
		case "block":
			return `block:${anchor.blockId}`;
		case "text":
			if (anchor.doc === "doc" && anchor.docId) return `doc:${anchor.docId}`;
			if (anchor.doc === "note" && anchor.blockId) return `block:${anchor.blockId}`;
			return containerId ? `project:${containerId}` : null;
		case "diff":
			return containerId ? `project:${containerId}` : null;
		default:
			// Anchors on an object (a region, a frame, file lines, a moment): the thread's object_id names the object.
			return containerId ? `project:${containerId}` : null;
	}
}

/** What a comment's text links to, from the thing it is on: rewritten on every edit, dropped with the comment. */
export async function syncCommentLinks(db: Db, input: { workspaceId: string; commentId: string; subjectKey: string | null; body: string; userId?: string | null }): Promise<void> {
	const originKey = `comment:${input.commentId}`;
	if (!input.subjectKey) return dropLinksOf(db, input.workspaceId, originKey);
	const targets = referencesOfMarkdown(input.body).map((ref) => ({ key: entityKey(ref) }));
	await syncLinks(db, { workspaceId: input.workspaceId, originKey, fromKey: input.subjectKey, targets, userId: input.userId });
}
