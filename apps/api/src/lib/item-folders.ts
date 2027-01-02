/**
 * What the Files page needs to know about folders without opening each one: the few names inside a folder, and which
 * folders of a project's home belong to an item (`<slug>/`, or a `KEY-n.item` bundle on layout v2), with the item's key
 * and title. The runner lists the disk; the item comes from the database, always of this project.
 */
import type { FolderEntry, ItemFolder } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { kindOfBundleName } from "@yard/shared/objects";
import type { FsEntry } from "@yard/shared/protocol";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { alias, container, item } from "../db/schema/index.ts";
import type { WorkspaceRow } from "./workspace-scope.ts";

type List = (path: string) => Promise<{ entries: FsEntry[] }>;

/** At most this many folders of one listing are looked into, this many at a time, for this many names each. */
const INSIDE_FOLDERS = 60;
const INSIDE_AT_ONCE = 8;
const INSIDE_NAMES = 100;

/** The entries, each plain folder with what is in it. One that cannot be read is left without. */
export async function insideOf(entries: readonly FsEntry[], ls: List): Promise<FolderEntry[]> {
	const out: FolderEntry[] = entries.map((e) => ({ ...e }));
	const folders = out.filter((e) => e.dir && kindOfBundleName(e.name) === null).slice(0, INSIDE_FOLDERS);
	const next = async (): Promise<void> => {
		for (let entry = folders.shift(); entry; entry = folders.shift()) {
			const found = await ls(entry.path).catch(() => null);
			if (found) entry.inside = { names: found.entries.slice(0, INSIDE_NAMES).map((e) => (e.dir ? `${e.name}/` : e.name)), total: found.entries.length };
		}
	};
	await Promise.all(Array.from({ length: INSIDE_AT_ONCE }, next));
	return out;
}

const BUNDLE = /^[A-Z][A-Z0-9]*-(\d+)\.item$/;
const WORKTREE = /^[A-Z][A-Z0-9]*-(\d+)--(.+?)(?:--f\d+)?$/;

/** The folders the project's items keep their files in: open ones first, then by number, the latest first. */
export async function itemFoldersOf(db: Db, ws: Pick<WorkspaceRow, "id" | "orgId" | "key">, ls: List): Promise<ItemFolder[]> {
	const nothing = { entries: [] as FsEntry[] };
	// Both layouts' places are read: the row can still say v1 for a home that was made on v2. A folder that is not
	// there is an empty one; the top must answer, or the caller says why it could not.
	const [top, archived, bundles, closed, worktrees] = await Promise.all([ls(""), ls(".archived").catch(() => nothing), ...[".yard/items", ".yard/archive/items", ".yard/worktrees"].map((p) => ls(p).catch(() => nothing))]);
	const items = await db.select({ id: item.id, number: item.number, title: item.title, status: item.derivedStatus, containerId: item.containerId, deletedAt: item.deletedAt }).from(item).where(eq(item.projectId, ws.id));
	const byId = new Map(items.map((i) => [i.id, i]));
	const byNumber = new Map(items.map((i) => [i.number, i]));
	const byContainer = new Map(items.flatMap((i) => (i.containerId ? [[i.containerId, i] as const] : [])));

	// A slug is the live container's; of deleted ones, and of aliases, the newest.
	const slugs = [...new Set([...top!.entries, ...archived!.entries].filter((e) => e.dir && !e.name.startsWith(".")).map((e) => e.name))];
	const containers = slugs.length ? await db.select({ id: container.id, slug: container.slug, title: container.title, closedAt: container.closedAt, deletedAt: container.deletedAt }).from(container).where(and(eq(container.workspaceId, ws.id), inArray(container.slug, slugs))).orderBy(asc(container.createdAt)) : [];
	const aliases = slugs.length ? await db.select({ slug: alias.oldValue, item: alias.targetId }).from(alias).where(and(eq(alias.orgId, ws.orgId), eq(alias.kind, "container_slug"), eq(alias.scopeId, ws.id), eq(alias.targetKind, "item"), inArray(alias.oldValue, slugs))).orderBy(asc(alias.createdAt)) : [];
	const bySlug = new Map(containers.toSorted((a, b) => Number(!a.deletedAt) - Number(!b.deletedAt)).map((c) => [c.slug, c]));
	const aliasOf = new Map(aliases.map((a) => [a.slug, a.item]));

	const checkouts = new Map<number, ItemFolder["checkouts"]>();
	for (const e of worktrees!.entries) {
		const m = e.dir ? WORKTREE.exec(e.name) : null;
		if (m) checkouts.set(Number(m[1]), [...(checkouts.get(Number(m[1])) ?? []), { repo: m[2]!, path: e.path }]);
	}

	const found: (ItemFolder & { number: number })[] = [];
	const add = (e: FsEntry, live: boolean, row: (typeof items)[number] | undefined, title: string) =>
		found.push({
			path: e.path,
			open: live && !!row && row.status !== "done" && !row.deletedAt,
			item: row ? { id: row.id, key: itemKey(ws.key, row.number), title: row.title } : null,
			title: row?.title ?? title,
			mtimeMs: e.mtimeMs,
			checkouts: row ? (checkouts.get(row.number) ?? []) : [],
			number: row?.number ?? 0,
		});
	for (const [entries, live] of [[top!.entries, true], [archived!.entries, false]] as const) {
		for (const e of entries) {
			if (!e.dir) continue;
			const c = bySlug.get(e.name);
			const row = (c && byContainer.get(c.id)) ?? byId.get(aliasOf.get(e.name) ?? "");
			// At the top only what the database knows; everything in `.archived/` was an item's.
			if (c || row || !live) add(e, live && !c?.closedAt && !c?.deletedAt, row, c?.title ?? e.name);
		}
	}
	for (const [entries, live] of [[bundles!.entries, true], [closed!.entries, false]] as const) {
		for (const e of entries) {
			const n = e.dir ? BUNDLE.exec(e.name)?.[1] : undefined;
			if (n) add(e, live, byNumber.get(Number(n)), e.name.replace(/\.item$/, ""));
		}
	}
	return found.sort((a, b) => Number(b.open) - Number(a.open) || b.number - a.number || a.title.localeCompare(b.title)).map(({ number: _n, ...folder }) => folder);
}
