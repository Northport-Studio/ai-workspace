/**
 * Canvas context pins went: a block's `pinned` flag no longer puts it in every chat and new project. What was pinned
 * moves to the sidebar's Pinned list (`Preferences.pins`) of everyone who may open the tab it is on, where it is
 * each person's own to keep or take off, and the flag is cleared from the block.
 *
 * Runs when the workspace's sheets are read while its runner is online, once at a time per workspace, until
 * `workspace.canvas_pins_moved_at` is set. Safe to run again after it stopped half way: a pin already in a list is not
 * added twice, and a document whose flags were cleared has nothing left to move.
 */
import { archivedIds, type Block, docIds, hasNoteText, noteFragmentName, readBlocks, updateBlock } from "@yard/shared/canvas";
import type { NavPin, Preferences } from "@yard/shared/contract";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import { and, eq, isNull } from "drizzle-orm";
import type * as Y from "yjs";
import { canvasSheet, orgMember, userPreference, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { titleOf } from "./chat/context.ts";
import { visibleSheets, workspaceAccess } from "./workspace-scope.ts";

type Deps = Pick<AppDeps, "db" | "rooms" | "links">;

/** As many pins as the sidebar keeps per workspace (`Preferences.pins`). */
const MAX_PINS = 200;

/** A pinned block of one document, as the sidebar lists it. */
export interface CanvasPin {
	id: string;
	label: string;
	blockType: Block["type"];
}

/** The pinned blocks of a document that a sidebar row can stand for: not archived, and something people see on the canvas. */
export function canvasPinsOf(doc: Y.Doc): CanvasPin[] {
	const all = readBlocks(doc);
	const archived = archivedIds(all);
	return all
		.filter((b) => b.pinned && !archived.has(b.id) && b.type !== "container" && b.type !== "setup" && b.type !== "chatlog")
		.sort((a, b) => a.y - b.y || a.x - b.x)
		.map((b) => ({ id: b.id, label: ((hasNoteText(b) ? titleFromMarkdown(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))), "") : "") || titleOf(b)).slice(0, 300), blockType: b.type }));
}

/** `list` with the pins added at the end; one already in it keeps its place, and the list stops at `MAX_PINS`. */
export function withPins(list: readonly NavPin[], pins: readonly NavPin[]): NavPin[] {
	const next = [...list];
	for (const pin of pins) {
		if (next.length >= MAX_PINS) break;
		if (!next.some((p) => p.kind === pin.kind && p.id === pin.id)) next.push(pin);
	}
	return next;
}

const running = new Map<string, Promise<number>>();

/** Moves the workspace's canvas pins (see above). Answers how many pins were moved; 0 when done already or the runner is not there. */
export function moveCanvasPins(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const busy = running.get(ws.id);
	if (busy) return busy;
	const work = moveAll(deps, ws)
		.catch((err) => {
			console.error(JSON.stringify({ tag: "canvas_pins_move_failed", workspaceId: ws.id, error: String(err) }));
			return 0;
		})
		.finally(() => running.delete(ws.id));
	running.set(ws.id, work);
	return work;
}

async function moveAll(deps: Deps, ws: { id: string; runnerId: string | null; status: string }): Promise<number> {
	const { db, rooms, links } = deps;
	const runnerId = ws.runnerId;
	if (!runnerId || ws.status !== "ready" || !links.isOnline(runnerId)) return 0;
	const [row] = await db.select({ orgId: workspace.orgId, movedAt: workspace.canvasPinsMovedAt }).from(workspace).where(eq(workspace.id, ws.id));
	if (!row || row.movedAt) return 0;

	// Every document that can hold blocks: the workspace's own, and each of its sheets.
	const sheets = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id));
	const places = [{ sheetId: null as string | null, docId: docIds.workspace(ws.id) }, ...sheets.map((s) => ({ sheetId: s.id as string | null, docId: docIds.sheet(ws.id, s.id) }))];
	const found: { sheetId: string | null; docId: string; pins: CanvasPin[] }[] = [];
	let unread = 0;
	for (const place of places) {
		const pins = await rooms.read(place.docId, runnerId, canvasPinsOf).catch(() => null);
		if (pins === null) unread++;
		else if (pins.length) found.push({ ...place, pins });
	}

	// Into the list of each person who may open the workspace, for the tabs they may open.
	let moved = 0;
	if (found.length) {
		const people = await db.select({ userId: orgMember.userId }).from(orgMember).where(eq(orgMember.orgId, row.orgId));
		for (const { userId } of people) {
			const access = await workspaceAccess(db, userId, ws.id);
			if (!access) continue;
			const open = new Set<string | null>([null, ...(await visibleSheets(db, userId, { workspaceId: ws.id, role: access.role })).map((s) => s.sheet.id)]);
			const pins = found.filter((place) => open.has(place.sheetId)).flatMap((place) => place.pins.map((pin): NavPin => ({ kind: "block", id: pin.id, label: pin.label, sheetId: place.sheetId, blockType: pin.blockType })));
			if (!pins.length) continue;
			await db.transaction(async (tx) => {
				const [stored] = await tx.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, userId)).for("update");
				const prefs: Preferences = stored?.prefs ?? {};
				const next: Preferences = { ...prefs, pins: { ...prefs.pins, [ws.id]: withPins(prefs.pins?.[ws.id] ?? [], pins) } };
				await tx.insert(userPreference).values({ userId, prefs: next }).onConflictDoUpdate({ target: userPreference.userId, set: { prefs: next } });
			});
			moved += pins.length;
		}
		// Then off the blocks: a run that stops before this adds nothing twice when it runs again.
		for (const place of found) {
			const ids = new Set(place.pins.map((pin) => pin.id));
			await rooms.edit(place.docId, runnerId, (doc) => {
				for (const block of readBlocks(doc)) if (block.pinned && ids.has(block.id)) updateBlock(doc, block.id, { pinned: undefined } as Partial<Block>);
			});
			await rooms.settle(place.docId);
		}
	}
	// A document that could not be read is tried again next time.
	if (unread) return moved;
	await db.update(workspace).set({ canvasPinsMovedAt: new Date() }).where(and(eq(workspace.id, ws.id), isNull(workspace.canvasPinsMovedAt)));
	console.log(JSON.stringify({ tag: "canvas_pins_moved", workspaceId: ws.id, documents: found.length, pins: found.reduce((n, place) => n + place.pins.length, 0) }));
	return moved;
}
