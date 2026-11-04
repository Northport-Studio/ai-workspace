/**
 * Boards went: a workspace keeps its docs and their library (prototypes, uploads, notes) in its own document,
 * `ws:<id>`. Each other board kept its docs in its first tab's document, which the migration that dropped boards left
 * as a sheet of kind `tab` (`drizzle/0091_remove_boards.sql`). This moves them in, with the same ids, so
 * `[[doc:…]]`, `[[block:…]]`, chats, pins, feedback links and projects' links keep finding them:
 *
 * - a `tab` whose document never had docs (a board that was never opened since docs) is a canvas: its blocks stay;
 * - any other `tab` has its docs, blocks and connectors copied into the workspace's document (what is
 *   there already is left as it is), what pointed at the tab is pointed at the workspace's document, and the tab is
 *   archived like a deleted one (its files kept in the workspace's history);
 * What was once kept to a few people is merged like the rest: everything in a workspace is open to its members.
 *
 * Runs when the workspace's sheets are read while its runner is online, once at a time per workspace. Safe to run
 * again after it stopped half way: nothing is copied twice and every step after the copy is idempotent.
 */
import { treesToNotes } from "@yard/shared/canvas";
import { Block, blocksMap, docIds, docsMap, edgesMap, getBlock, getDoc, hasNoteText, keepsDocs, noteFragmentName, pageFragment, readBlocks, readDocs, readEdges, type DocMeta, type Edge } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { NavPin, Preferences } from "@yard/shared/contract";
import { canvasSheet, chat, chatQueue, container, cronMonitor, feedbackEntry, flow, insightBoard, monitorEnvironment, userPreference, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { accessChanged } from "./access-changed.ts";

type Deps = Pick<AppDeps, "db" | "rooms" | "links" | "broker">;

/** What one document of docs holds, as read for the merge. */
interface Held {
	keepsDocs: boolean;
	blocks: Block[];
	notes: Map<string, string>;
	docs: DocMeta[];
	pages: Map<string, string>;
	edges: Edge[];
}

const running = new Map<string, Promise<number>>();

/** Merges the workspace's `tab` sheets (see above). Answers how many changed; 0 when the runner is not there. */
export function mergeDocTabs(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const busy = running.get(ws.id);
	if (busy) return busy;
	const work = mergeAll(deps, ws).finally(() => running.delete(ws.id));
	running.set(ws.id, work);
	return work;
}

/** Tree blocks of the workspace's documents become notes holding their outline, once, as their sheets are read. */
export async function convertTrees(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<void> {
	const { db, links, rooms } = deps;
	const runnerId = ws.runnerId;
	if (!runnerId || ws.status !== "ready" || !links.isOnline(runnerId)) return;
	const sheets = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id));
	for (const docId of [docIds.workspace(ws.id), ...sheets.map((s) => docIds.sheet(ws.id, s.id))]) {
		try {
			const has = await rooms.read(docId, runnerId, (doc) => readBlocks(doc).some((b) => b.type === "tree"));
			if (has) await rooms.edit(docId, runnerId, (doc) => void treesToNotes(doc, (noteId, markdown) => applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(noteId)), markdown, "trees")));
		} catch (err) {
			console.error(JSON.stringify({ tag: "tree_convert_failed", docId, error: String(err) }));
		}
	}
}

async function mergeAll(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const { db, links } = deps;
	const tabs = await db.select().from(canvasSheet).where(and(eq(canvasSheet.workspaceId, ws.id), eq(canvasSheet.kind, "tab")));
	const runnerId = ws.runnerId;
	await convertTrees(deps, ws).catch(() => {});
	if (!tabs.length || !runnerId || ws.status !== "ready" || !links.isOnline(runnerId)) return 0;
	let changed = 0;
	for (const tab of tabs) {
		try {
			if (await mergeTab(deps, ws.id, runnerId, tab)) changed++;
		} catch (err) {
			console.error(JSON.stringify({ tag: "docs_merge_failed", workspaceId: ws.id, sheetId: tab.id, error: String(err) }));
		}
	}
	if (changed) deps.broker.publish(`ws:${ws.id}`, "sheets.changed", { workspaceId: ws.id });
	return changed;
}

/** One `tab`: made a canvas, or merged and archived. True when something changed. */
export async function mergeTab(deps: Deps, workspaceId: string, runnerId: string, tab: typeof canvasSheet.$inferSelect): Promise<boolean> {
	const { db, rooms } = deps;
	const source = docIds.sheet(workspaceId, tab.id);
	const held = await rooms.read(source, runnerId, read);
	if (!held.keepsDocs) {
		await db.update(canvasSheet).set({ kind: "canvas" }).where(and(eq(canvasSheet.id, tab.id), eq(canvasSheet.kind, "tab")));
		return true;
	}
	const target = docIds.workspace(workspaceId);
	await rooms.edit(target, runnerId, (doc) => copyInto(doc, held));
	await rooms.settle(target);
	await repoint(deps, workspaceId, tab.id);
	// Gone from the list first, so nobody opens it again; then the runner keeps its files in the workspace's history.
	await db.delete(canvasSheet).where(eq(canvasSheet.id, tab.id));
	await rooms.recheck(source, async () => null);
	await rooms.settle(source);
	rooms.drop(source);
	await deps.links.call(runnerId, "doc.archive", { workspaceId, sheet: tab.id, author: { name: "Yard", email: "yard@localhost" } }, { timeoutMs: 60_000 });
	console.log(JSON.stringify({ tag: "docs_merged", workspaceId, sheetId: tab.id, docs: held.docs.length, blocks: held.blocks.length }));
	return true;
}

function read(doc: import("yjs").Doc): Held {
	const blocks = readBlocks(doc);
	const docs = readDocs(doc);
	return {
		keepsDocs: keepsDocs(doc),
		blocks,
		notes: new Map(blocks.filter(hasNoteText).map((b) => [b.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id)))])),
		docs,
		pages: new Map(docs.map((meta) => [meta.id, fragmentToMarkdown(pageFragment(doc, meta.id))])),
		edges: readEdges(doc),
	};
}

/** Adds what the workspace's document does not have yet, by id: blocks with their notes' text, docs after its own, connectors. */
export function copyInto(doc: import("yjs").Doc, held: Held): { docs: number; blocks: number } {
	let blocks = 0;
	let docs = 0;
	for (const block of held.blocks) {
		if (getBlock(doc, block.id)) continue;
		// A note's file is named in the document it lives in: here it gets the workspace's own.
		const copy = Block.safeParse({ ...block, ...(hasNoteText(block) ? { file: undefined } : {}) });
		if (!copy.success) continue;
		blocksMap(doc).set(block.id, copy.data);
		const text = held.notes.get(block.id);
		if (text) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), text, "merge");
		blocks++;
	}
	let position = (readDocs(doc).at(-1)?.position ?? -1) + 1;
	for (const meta of held.docs) {
		if (getDoc(doc, meta.id)) continue;
		docsMap(doc).set(meta.id, { ...meta, position: position++ });
		applyMarkdownToFragment(pageFragment(doc, meta.id), held.pages.get(meta.id) ?? "", "merge");
		docs++;
	}
	const edges = edgesMap(doc);
	for (const edge of held.edges) if (!edges.has(edge.id)) edges.set(edge.id, edge);
	return { docs, blocks };
}

/** Everything that named the tab names the workspace's own document now: its blocks and docs are there. */
async function repoint(deps: Deps, workspaceId: string, sheetId: string): Promise<void> {
	const { db } = deps;
	const docId = docIds.sheet(workspaceId, sheetId);
	await db.transaction(async (tx) => {
		// A block's chat whose block already had one in the workspace's document is closed: one open chat per block.
		const open = (await tx.select({ blockId: chat.blockId }).from(chat).where(and(eq(chat.workspaceId, workspaceId), isNull(chat.sheetId), isNotNull(chat.blockId), isNull(chat.closedAt)))).flatMap((r) => (r.blockId ? [r.blockId] : []));
		if (open.length) await tx.update(chat).set({ closedAt: new Date() }).where(and(eq(chat.sheetId, sheetId), inArray(chat.blockId, open), isNull(chat.closedAt)));
		await tx.update(chat).set({ sheetId: null }).where(and(eq(chat.sheetId, sheetId), isNotNull(chat.blockId)));
		await tx.update(chat).set({ sheetId: null, scope: null }).where(and(eq(chat.sheetId, sheetId), eq(chat.scope, "doc")));
		await tx.update(chatQueue).set({ sheetId: null }).where(eq(chatQueue.sheetId, sheetId));
		await tx.update(container).set({ sourceSheetId: null }).where(and(eq(container.workspaceId, workspaceId), eq(container.sourceSheetId, sheetId)));
		// The stats it held: their cards would go with the sheet (`insight_board.sheet_id` cascades).
		await tx.update(insightBoard).set({ sheetId: null }).where(eq(insightBoard.sheetId, sheetId));
		for (const table of [flow, cronMonitor, monitorEnvironment]) await tx.update(table).set({ docId: docIds.workspace(workspaceId) }).where(and(eq(table.workspaceId, workspaceId), eq(table.docId, docId)));
		await tx
			.update(feedbackEntry)
			.set({ made: sql`(select coalesce(jsonb_agg(case when m.v->>'sheetId' = ${sheetId} then m.v || '{"sheetId": null}'::jsonb else m.v end order by m.n), '[]'::jsonb) from jsonb_array_elements(${feedbackEntry.made}) with ordinality as m(v, n))` })
			.where(and(eq(feedbackEntry.workspaceId, workspaceId), sql`${feedbackEntry.made} @> ${JSON.stringify([{ sheetId }])}::jsonb`));
		// People's sidebar pins of what the tab held: they name the workspace's document now.
		const pinned = await tx
			.select({ userId: userPreference.userId, prefs: userPreference.prefs })
			.from(userPreference)
			.where(sql`${userPreference.prefs}->'pins'->${workspaceId}::text @> ${JSON.stringify([{ sheetId }])}::jsonb`)
			.for("update");
		for (const row of pinned) {
			const next = repointedPins(row.prefs.pins?.[workspaceId] ?? [], (pin) => pin.sheetId === sheetId);
			if (next) await tx.update(userPreference).set({ prefs: withWorkspacePins(row.prefs, workspaceId, next) }).where(eq(userPreference.userId, row.userId));
		}
	});
	accessChanged(deps.broker, { workspaceId });
}

/** `list` with every pin `stale` picks pointed at the workspace's own document (`sheetId: null`); null when none is. */
export function repointedPins(list: readonly NavPin[], stale: (pin: NavPin) => boolean): NavPin[] | null {
	let changed = false;
	const next = list.map((pin) => {
		if (typeof pin.sheetId !== "string" || !stale(pin)) return pin;
		changed = true;
		return { ...pin, sheetId: null };
	});
	return changed ? next : null;
}

const withWorkspacePins = (prefs: Preferences, workspaceId: string, pins: NavPin[]): Preferences => ({ ...prefs, pins: { ...prefs.pins, [workspaceId]: pins } });

const repairing = new Map<string, Promise<number>>();

/**
 * Pins kept from before `repoint` moved them: a pin naming a sheet the workspace no longer has, whose doc, prototype or
 * block is in the workspace's own document (its board tab was merged, ids kept), names that document. A pin whose
 * target is not there either is left as it is: the overview shows it as gone, to be unpinned. Runs once per workspace
 * (`workspace.pins_repointed_at`), while its runner is online; answers how many pins were changed.
 */
export function repairPins(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const busy = repairing.get(ws.id);
	if (busy) return busy;
	const work = repairAll(deps, ws)
		.catch((err) => {
			console.error(JSON.stringify({ tag: "pins_repoint_failed", workspaceId: ws.id, error: String(err) }));
			return 0;
		})
		.finally(() => repairing.delete(ws.id));
	repairing.set(ws.id, work);
	return work;
}

async function repairAll(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const { db, rooms, links } = deps;
	const runnerId = ws.runnerId;
	if (!runnerId || ws.status !== "ready" || !links.isOnline(runnerId)) return 0;
	const [row] = await db.select({ at: workspace.pinsRepointedAt }).from(workspace).where(eq(workspace.id, ws.id));
	if (!row || row.at) return 0;

	const sheets = new Set((await db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id))).map((s) => s.id));
	const stale = (pin: NavPin) => typeof pin.sheetId === "string" && !sheets.has(pin.sheetId);
	const people = await db.select({ userId: userPreference.userId, prefs: userPreference.prefs }).from(userPreference).where(sql`${userPreference.prefs}->'pins'->${ws.id}::text is not null`);
	let changed = 0;
	if (people.some((p) => (p.prefs.pins?.[ws.id] ?? []).some(stale))) {
		const held = await rooms.read(docIds.workspace(ws.id), runnerId, (doc) => ({ blocks: new Set(readBlocks(doc).map((b) => b.id)), docs: new Set(readDocs(doc).map((d) => d.id)) }));
		const inWorkspace = (pin: NavPin) => (pin.kind === "doc" ? held.docs.has(pin.id) : held.blocks.has(pin.id));
		for (const { userId } of people) {
			await db.transaction(async (tx) => {
				const [stored] = await tx.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, userId)).for("update");
				if (!stored) return;
				const next = repointedPins(stored.prefs.pins?.[ws.id] ?? [], (pin) => stale(pin) && inWorkspace(pin));
				if (!next) return;
				changed += next.filter((pin, i) => pin !== stored.prefs.pins![ws.id]![i]).length;
				await tx.update(userPreference).set({ prefs: withWorkspacePins(stored.prefs, ws.id, next) }).where(eq(userPreference.userId, userId));
			});
		}
	}
	await db.update(workspace).set({ pinsRepointedAt: new Date() }).where(and(eq(workspace.id, ws.id), isNull(workspace.pinsRepointedAt)));
	if (changed) console.log(JSON.stringify({ tag: "pins_repointed", workspaceId: ws.id, pins: changed }));
	return changed;
}
