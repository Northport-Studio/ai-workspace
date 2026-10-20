import { docIds, parseDocId, readBlocks } from "@yard/shared/canvas";
import type { QuickStart } from "@yard/shared/contract";
import { and, eq, gt, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { appConfig, canvasSheet, container, cronMonitor, flow, insightBoard, insightCard, orgInvite, orgMember, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { DocRooms } from "../ws/doc-rooms.ts";

/**
 * Getting started: ten things a workspace does, one of each. A step is done from what the workspace holds, however
 * that came about, never from a click on the guide.
 *
 * What each one reads:
 * - `repo`: a row in `workspace_repo` (a repository connected to the workspace).
 * - `context`: a note, picture, file or link on any tab's document; when no document can be read (the runner is
 *   offline), what was last seen there.
 * - `invite`: a second member of the organization, a person given a role on the workspace, or an invitation that can
 *   still be used.
 * - `work`: a project with flow `direct`, not deleted.
 * - `spec`: a project with flow `spec`, not deleted.
 * - `prototype`: a prototype block on any tab's document; read like `context`.
 * - `investigate`: a tab that is an investigation (`canvas_sheet.kind`).
 * - `monitor`: a flow or cron monitor of the workspace itself with `liveAt` set (a draft has none).
 * - `numbers`: an `insight_card` whose query a person approved.
 * - `app`: an app configured for the workspace (`app_config` in the workspace's layer, not disabled).
 */

/** What the documents say; null where none could be read. */
export interface DocumentFacts {
	context: boolean;
	prototype: boolean;
}

export interface QuickStartFacts {
	documents: DocumentFacts | null;
	/** What the documents said the last time they could be read. */
	lastDocuments?: DocumentFacts | null;
	repoConnected: boolean;
	invited: boolean;
	directProject: boolean;
	specProject: boolean;
	investigation: boolean;
	liveMonitor: boolean;
	approvedStat: boolean;
	app: boolean;
}

export function quickStartOf(facts: QuickStartFacts, hiddenAt: Date | null): QuickStart {
	const documents = facts.documents ?? facts.lastDocuments ?? null;
	const steps = {
		repo: facts.repoConnected,
		context: documents?.context ?? false,
		invite: facts.invited,
		work: facts.directProject,
		spec: facts.specProject,
		prototype: documents?.prototype ?? false,
		investigate: facts.investigation,
		monitor: facts.liveMonitor,
		numbers: facts.approvedStat,
		app: facts.app,
	};
	const values = Object.values(steps);
	return { steps, done: values.filter(Boolean).length, total: values.length, hiddenAt: hiddenAt?.toISOString() ?? null };
}

/** The blocks that are context a person brought in: what an agent is pointed at. */
const CONTEXT_TYPES = new Set(["note", "image", "file", "link"]);

/** The facts of one document's blocks. */
export function documentFactsOf(blocks: readonly { type: string; archived?: unknown }[]): DocumentFacts {
	const shown = blocks.filter((b) => !b.archived);
	return { context: shown.some((b) => CONTEXT_TYPES.has(b.type)), prototype: shown.some((b) => b.type === "prototype") };
}

/** How long what the documents said is taken as current; a change to an open document forgets it at once. */
const FRESH_MS = 20_000;
/** How long reading the documents may take before the answer goes without them. */
const READ_TIMEOUT_MS = 4_000;
/** Tabs read at most. */
const MAX_TABS = 60;

const seen = new WeakMap<DocRooms, Map<string, { at: number; facts: DocumentFacts }>>();

function cacheOf(rooms: DocRooms): Map<string, { at: number; facts: DocumentFacts }> {
	let cache = seen.get(rooms);
	if (!cache) {
		const made = new Map<string, { at: number; facts: DocumentFacts }>();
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

/** Reads every tab of the workspace for a block of context and a prototype; null when they cannot be read now. */
async function readDocuments(deps: Pick<AppDeps, "db" | "rooms" | "links">, ws: { id: string; runnerId: string | null; status: string }): Promise<DocumentFacts | null> {
	const runnerId = ws.runnerId;
	if (!runnerId || ws.status !== "ready" || !deps.links.isOnline(runnerId)) return null;
	const sheets = await deps.db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id)).orderBy(canvasSheet.position).limit(MAX_TABS);
	const facts: DocumentFacts = { context: false, prototype: false };
	const read = (async () => {
		for (const docId of [docIds.workspace(ws.id), ...sheets.map((s) => docIds.sheet(ws.id, s.id))]) {
			const one = await deps.rooms.read(docId, runnerId, (doc) => documentFactsOf(readBlocks(doc)));
			facts.context ||= one.context;
			facts.prototype ||= one.prototype;
			if (facts.context && facts.prototype) break;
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
 * The workspace's quick start. `docs: false` reads no document (a list of many workspaces): the documents' part is then
 * what was last seen, or the database's stand-ins.
 */
export async function readQuickStart(deps: Pick<AppDeps, "db" | "rooms" | "links">, ws: { id: string; orgId: string; runnerId: string | null; status: string; quickStartHiddenAt: Date | null }, opts: { docs?: boolean } = {}): Promise<QuickStart> {
	const { db } = deps;
	const cache = cacheOf(deps.rooms);
	const known = cache.get(ws.id) ?? null;
	let documents: DocumentFacts | null = known && Date.now() - known.at < FRESH_MS ? known.facts : null;
	if (!documents && opts.docs !== false) {
		documents = await readDocuments(deps, ws);
		if (documents) cache.set(ws.id, { at: Date.now(), facts: documents });
	}
	const [connected] = await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, ws.id)).limit(1);
	const projects = await db.selectDistinct({ flow: container.flow }).from(container).where(and(eq(container.workspaceId, ws.id), isNull(container.deletedAt)));
	const [liveFlow] = await db.select({ id: flow.id }).from(flow).where(and(eq(flow.workspaceId, ws.id), isNotNull(flow.liveAt), isNull(flow.containerId))).limit(1);
	const [liveCron] = liveFlow ? [liveFlow] : await db.select({ id: cronMonitor.id }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, ws.id), isNotNull(cronMonitor.liveAt), isNull(cronMonitor.containerId))).limit(1);
	const [stat] = await db
		.select({ id: insightCard.id })
		.from(insightCard)
		.innerJoin(insightBoard, eq(insightBoard.id, insightCard.boardId))
		.where(and(eq(insightBoard.workspaceId, ws.id), eq(insightCard.status, "approved"), ne(insightCard.sql, "")))
		.limit(1);
	const [app] = await db.select({ id: appConfig.id }).from(appConfig).where(and(eq(appConfig.scope, "workspace"), eq(appConfig.workspaceId, ws.id), eq(appConfig.disabled, false))).limit(1);
	return quickStartOf(
		{
			documents,
			lastDocuments: known?.facts ?? null,
			repoConnected: !!connected,
			invited: await hasSecondPerson(db, ws),
			directProject: projects.some((p) => p.flow === "direct"),
			specProject: projects.some((p) => p.flow === "spec"),
			investigation: await hasInvestigation(db, ws.id),
			liveMonitor: !!liveCron,
			approvedStat: !!stat,
			app: !!app,
		},
		ws.quickStartHiddenAt,
	);
}

/** Someone besides the first person: a second member of the organization, a role given on the workspace, or an invitation still open. */
async function hasSecondPerson(db: AppDeps["db"], ws: { id: string; orgId: string }): Promise<boolean> {
	const members = await db.select({ id: orgMember.userId }).from(orgMember).where(eq(orgMember.orgId, ws.orgId)).limit(2);
	if (members.length > 1) return true;
	const [granted] = await db.select({ id: workspaceMember.userId }).from(workspaceMember).where(and(eq(workspaceMember.workspaceId, ws.id), ne(workspaceMember.userId, members[0]?.id ?? ""))).limit(1);
	if (granted) return true;
	const [open] = await db
		.select({ id: orgInvite.id })
		.from(orgInvite)
		.where(and(eq(orgInvite.orgId, ws.orgId), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date()), or(isNull(orgInvite.maxUses), lt(orgInvite.uses, orgInvite.maxUses)), or(isNull(orgInvite.workspaceId), eq(orgInvite.workspaceId, ws.id))))
		.limit(1);
	return !!open;
}

/** A tab that is an investigation. */
async function hasInvestigation(db: AppDeps["db"], workspaceId: string): Promise<boolean> {
	const [found] = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, workspaceId), eq(canvasSheet.kind, "investigation"))).limit(1);
	return !!found;
}
