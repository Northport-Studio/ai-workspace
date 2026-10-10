import { docIds, parseDocId, readBlocks } from "@yard/shared/canvas";
import type { QuickStart } from "@yard/shared/contract";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { canvasSheet, container, cronMonitor, flow, insightBoard, insightCard, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";

/**
 * Quick start: five steps a workspace is set up with. A step is done from what the workspace holds, however that
 * came about, never from a click on the guide.
 *
 * What each one reads:
 * - `repo`: a `repo` block on any tab's document; when no document can be read (the runner is offline), a row in
 *   `workspace_repo` instead (a mounted repository).
 * - `pin`: a pinned block on any tab's document; when no document can be read, what was last seen there.
 * - `spec`: a project with `container.specBlockId` (made from a spec block), not deleted.
 * - `monitors`: a flow or cron monitor of the workspace itself with `liveAt` set (a draft has none).
 * - `stats`: an `insight_card` whose query a person approved.
 */

/** What the documents say; null where none could be read. */
export interface BoardFacts {
	repoBlock: boolean;
	pinned: boolean;
}

export interface QuickStartFacts {
	boards: BoardFacts | null;
	/** What the documents said the last time they could be read. */
	lastBoards?: BoardFacts | null;
	repoMounted: boolean;
	specProject: boolean;
	liveMonitor: boolean;
	approvedStat: boolean;
}

export function quickStartOf(facts: QuickStartFacts, hiddenAt: Date | null): QuickStart {
	const steps = {
		repo: facts.boards ? facts.boards.repoBlock : (facts.lastBoards?.repoBlock ?? false) || facts.repoMounted,
		pin: (facts.boards ?? facts.lastBoards)?.pinned ?? false,
		spec: facts.specProject,
		monitors: facts.liveMonitor,
		stats: facts.approvedStat,
	};
	const values = Object.values(steps);
	return { steps, done: values.filter(Boolean).length, total: values.length, hiddenAt: hiddenAt?.toISOString() ?? null };
}

/** The facts of one document's blocks. */
export function boardFactsOf(blocks: readonly { type: string; pinned?: boolean; archived?: unknown }[]): BoardFacts {
	const shown = blocks.filter((b) => !b.archived);
	return { repoBlock: shown.some((b) => b.type === "repo"), pinned: shown.some((b) => b.pinned === true) };
}

/** How long what the documents said is taken as current; a change to an open document forgets it at once. */
const FRESH_MS = 20_000;
/** How long reading the documents may take before the answer goes without them. */
const READ_TIMEOUT_MS = 4_000;
/** Tabs read at most. */
const MAX_TABS = 60;

const seen = new WeakMap<DocRooms, Map<string, { at: number; facts: BoardFacts }>>();

function cacheOf(rooms: DocRooms): Map<string, { at: number; facts: BoardFacts }> {
	let cache = seen.get(rooms);
	if (!cache) {
		const made = new Map<string, { at: number; facts: BoardFacts }>();
		// What was read is out of date as soon as someone changes a tab: the next read looks again.
		rooms.changed.push((docId) => {
			const ref = parseDocId(docId);
			const entry = ref && !ref.container ? made.get(ref.workspaceId) : null;
			if (entry) entry.at = 0;
		});
		seen.set(rooms, made);
		cache = made;
	}
	return cache;
}

/** Reads every tab of the workspace for a repository block and a pinned block; null when they cannot be read now. */
async function readBoards(deps: Pick<AppDeps, "db" | "rooms" | "links">, ws: { id: string; runnerId: string | null; status: string }): Promise<BoardFacts | null> {
	const runnerId = ws.runnerId;
	if (!runnerId || ws.status !== "ready" || !deps.links.isOnline(runnerId)) return null;
	const sheets = await deps.db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id)).orderBy(canvasSheet.position).limit(MAX_TABS);
	const facts: BoardFacts = { repoBlock: false, pinned: false };
	const read = (async () => {
		for (const docId of [docIds.workspace(ws.id), ...sheets.map((s) => docIds.sheet(ws.id, s.id))]) {
			const one = await deps.rooms.read(docId, runnerId, (doc) => boardFactsOf(readBlocks(doc)));
			facts.repoBlock ||= one.repoBlock;
			facts.pinned ||= one.pinned;
			if (facts.repoBlock && facts.pinned) break;
		}
		return facts;
	})();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS);
		timer.unref?.();
	});
	try {
		return await Promise.race([read, late]);
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		// A read that ran past the wait still finishes; its failure is nobody's to handle.
		read.catch(() => {});
	}
}

/**
 * The workspace's quick start. `docs: false` reads no document (a list of many workspaces): the boards' part is then
 * what was last seen, or the database's stand-ins.
 */
export async function readQuickStart(deps: Pick<AppDeps, "db" | "rooms" | "links">, ws: { id: string; runnerId: string | null; status: string; quickStartHiddenAt: Date | null }, opts: { docs?: boolean } = {}): Promise<QuickStart> {
	const { db } = deps;
	const cache = cacheOf(deps.rooms);
	const known = cache.get(ws.id) ?? null;
	let boards: BoardFacts | null = known && Date.now() - known.at < FRESH_MS ? known.facts : null;
	if (!boards && opts.docs !== false) {
		boards = await readBoards(deps, ws);
		if (boards) cache.set(ws.id, { at: Date.now(), facts: boards });
	}
	const [mounted] = await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, ws.id)).limit(1);
	const [fromSpec] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, ws.id), isNotNull(container.specBlockId), isNull(container.deletedAt))).limit(1);
	const [liveFlow] = await db.select({ id: flow.id }).from(flow).where(and(eq(flow.workspaceId, ws.id), isNotNull(flow.liveAt), isNull(flow.containerId))).limit(1);
	const [liveCron] = liveFlow ? [liveFlow] : await db.select({ id: cronMonitor.id }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, ws.id), isNotNull(cronMonitor.liveAt), isNull(cronMonitor.containerId))).limit(1);
	const [stat] = await db
		.select({ id: insightCard.id })
		.from(insightCard)
		.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
		.where(and(eq(insightBoard.workspaceId, ws.id), eq(insightCard.status, "approved"), ne(insightCard.sql, "")))
		.limit(1);
	return quickStartOf({ boards, lastBoards: known?.facts ?? null, repoMounted: !!mounted, specProject: !!fromSpec, liveMonitor: !!liveCron, approvedStat: !!stat }, ws.quickStartHiddenAt);
}
