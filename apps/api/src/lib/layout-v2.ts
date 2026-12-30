import { notFound } from "@yard/shared";
import { SYNC_V2_PROTOCOL } from "@yard/shared/protocol";
import type { TopicPayloads } from "@yard/shared/realtime";
import { and, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import { item, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { RunnerCallError } from "./link-registry.ts";
import { writeProjectMeta } from "./meta-mirror.ts";
import { moveMode, orgFlags, recordEvent } from "./migrate/rollout.ts";
import { publishProject } from "./realtime.ts";

/**
 * Moves a project's folder to layout v2 on its home runner (`layout.migrate`, DM17–DM22) as one orchestrated step
 * (DM24):
 *
 *   rehearse  the move is tried on a copy of the folder's shape on the runner (`rehearse: true`); a failed rehearsal
 *             stops here and nothing in the folder changed
 *   pause     `migration_state` = pausing: new turns wait in their queues, the running ones are given up to
 *             `DRAIN_MS` to end; then paused (the project is read-only, the banner says so)
 *   move      moving: the runner freezes the workspace, backs up, moves, repairs the worktrees, writes the marker last
 *   meta      each item's bundle path is recorded and its `.meta` mirrors are written (`writeProjectMeta`)
 *   done      layout_version = 2, live; the waiting messages run
 *
 * A failure after the pause rolls the folder back (`layout.rollback`) and leaves the project live on layout 1,
 * `failed` only when the rollback failed too. Every step goes out as `project.migration` on `project:<id>`, so the
 * read-only banner can follow it. A project on v2 already takes the same path for what was added since (an item
 * made after the move, worktrees of a move before DM22): an incremental run, rolled back with the rest.
 *
 * The API only asks; the runner moves the files.
 */
export type LayoutDeps = Pick<AppDeps, "db" | "links" | "workspaces" | "broker"> & { chats?: Pick<AppDeps["chats"], "busyIn" | "drainWorkspace"> };

export type LayoutStep = TopicPayloads["project.migration"]["step"];
type State = TopicPayloads["project.migration"]["state"];

export interface LayoutMoveResult {
	/** rehearsed: only the rehearsal ran (`rehearseOnly`); nothing: the folder had nothing to move. */
	outcome: "moved" | "rehearsed" | "nothing" | "rehearsal_failed" | "rolled_back" | "failed";
	moved: number;
	layoutVersion: number;
	error?: string;
}

/** How long running turns are given to end before the move goes on without them (the runner stops what is left). */
export const DRAIN_MS = 90_000;
const POLL_MS = 2_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function projectRow(deps: LayoutDeps, workspaceId: string) {
	const [ws] = await deps.db
		.select({ id: workspace.id, runnerId: workspace.runnerId, key: workspace.key, layoutVersion: workspace.layoutVersion, migrationState: workspace.migrationState })
		.from(workspace)
		.where(eq(workspace.id, workspaceId));
	return ws ?? null;
}

/** Items that have a folder (a slug), with their project key and number: what the runner makes bundles of. */
async function layoutItems(deps: LayoutDeps, workspaceId: string, key: string | null) {
	if (!key) return [];
	const rows = await deps.db.select({ slug: item.slug, n: item.number, title: item.title }).from(item).where(and(eq(item.projectId, workspaceId), isNotNull(item.slug), isNull(item.deletedAt)));
	return rows.flatMap((i) => (i.slug ? [{ slug: i.slug, key, n: i.n, title: i.title.slice(0, 200) }] : [])).slice(0, 5000);
}

async function setState(deps: LayoutDeps, workspaceId: string, values: { migrationState: State; layoutVersion?: number }, step: LayoutStep, error?: string): Promise<void> {
	const row = await deps.workspaces.set(workspaceId, values);
	if (row) deps.workspaces.announce(row);
	publishProject(deps.broker, workspaceId, "project.migration", { projectId: workspaceId, state: values.migrationState, step, layoutVersion: row?.layoutVersion ?? values.layoutVersion ?? 1, error: error ?? null });
}

/** Whether the project's runner can take the move now. A reason when not (offline, or a Yard too old for it). */
export function moveBlocker(deps: Pick<AppDeps, "links">, runnerId: string | null): string | null {
	if (!runnerId) return "This project is not on a computer.";
	if (!deps.links.isOnline(runnerId)) return "The project's computer is offline.";
	if ((deps.links.protocol(runnerId) ?? 0) < SYNC_V2_PROTOCOL) return "The project's computer runs an older Yard; update it first.";
	return null;
}

const orgOf = async (deps: Pick<LayoutDeps, "db">, workspaceId: string) => (await deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId)))[0]?.orgId ?? null;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 500);

export async function migrateProjectLayout(deps: LayoutDeps, workspaceId: string, options: { rehearseOnly?: boolean; drainMs?: number } = {}): Promise<LayoutMoveResult> {
	const { db, links } = deps;
	const ws = await projectRow(deps, workspaceId);
	if (!ws) throw notFound("project");
	const blocker = moveBlocker(deps, ws.runnerId);
	if (blocker) throw new RunnerCallError(ws.runnerId && links.isOnline(ws.runnerId) ? "unknown_method" : "runner_offline", blocker);
	if (ws.migrationState !== "live" && ws.migrationState !== "failed") throw new RunnerCallError("busy", "This project is being moved already.");
	const runnerId = ws.runnerId!;
	const items = await layoutItems(deps, workspaceId, ws.key);

	// 1. On a copy first: a move that would not come back whole is never made.
	const rehearsal = (await links.call(runnerId, "layout.migrate", { workspaceId, items, rehearse: true }, { timeoutMs: 10 * 60_000 })).rehearsal;
	if (!rehearsal) {
		publishProject(deps.broker, workspaceId, "project.migration", { projectId: workspaceId, state: ws.migrationState, step: "rehearse", layoutVersion: ws.layoutVersion, error: "The project's computer cannot rehearse the move; update it first." });
		return { outcome: "rehearsal_failed", moved: 0, layoutVersion: ws.layoutVersion, error: "rehearsal_unsupported" };
	}
	if (!rehearsal.ok) {
		const error = rehearsal.skipped ? "The folder is too big to rehearse the move." : (rehearsal.error ?? `The rehearsal did not bring back ${rehearsal.missing.length} entries (${rehearsal.missing.slice(0, 3).join(", ")}).`);
		publishProject(deps.broker, workspaceId, "project.migration", { projectId: workspaceId, state: ws.migrationState, step: "rehearse", layoutVersion: ws.layoutVersion, error });
		return { outcome: "rehearsal_failed", moved: 0, layoutVersion: ws.layoutVersion, error };
	}
	if (options.rehearseOnly) {
		publishProject(deps.broker, workspaceId, "project.migration", { projectId: workspaceId, state: ws.migrationState, step: "rehearse", layoutVersion: ws.layoutVersion, error: null });
		return { outcome: "rehearsed", moved: rehearsal.moved, layoutVersion: ws.layoutVersion };
	}
	// The copy had nothing to move (a v2 home with nothing new): no pause at all.
	if (rehearsal.moved === 0 && ws.layoutVersion === 2) return { outcome: "nothing", moved: 0, layoutVersion: 2 };

	// 2. Pause: new turns wait; running ones get a while to end.
	await setState(deps, workspaceId, { migrationState: "pausing" }, "pause");
	const until = Date.now() + (options.drainMs ?? DRAIN_MS);
	while (deps.chats && deps.chats.busyIn(workspaceId) > 0 && Date.now() < until) await sleep(Math.min(POLL_MS, Math.max(0, until - Date.now())));
	await setState(deps, workspaceId, { migrationState: "paused" }, "pause");

	// 3. Move (the runner backs up first and journals every step).
	await setState(deps, workspaceId, { migrationState: "moving" }, "move");
	let moved = 0;
	try {
		const result = await links.call(runnerId, "layout.migrate", { workspaceId, items }, { timeoutMs: 30 * 60_000 });
		moved = result.moved;
		// 4. The rows follow the folder, then the mirrors are written into the bundles.
		await setState(deps, workspaceId, { migrationState: "moving" }, "meta");
		for (const [slug, bundle] of Object.entries(result.bundles)) {
			await db
				.update(item)
				.set({ bundlePath: `.yard/items/${bundle}` })
				.where(and(eq(item.projectId, workspaceId), eq(item.slug, slug), or(isNull(item.bundlePath), ne(item.bundlePath, `.yard/items/${bundle}`))));
		}
		if (result.version === 2) await writeProjectMeta(deps, workspaceId);
		await setState(deps, workspaceId, { migrationState: "live", layoutVersion: result.version }, "done");
		// The soak record (DM44): the first time the project is live on v2.
		if (result.version === 2 && ws.layoutVersion !== 2) await recordEvent(deps, { kind: "project_live", projectId: workspaceId, orgId: await orgOf(deps, workspaceId) });
		return { outcome: result.migrated ? "moved" : "nothing", moved, layoutVersion: result.version };
	} catch (err) {
		const error = message(err);
		// 5. Back as it was: the folder from the runner's backup, the rows to layout 1.
		await setState(deps, workspaceId, { migrationState: "moving" }, "rollback", error);
		try {
			await links.call(runnerId, "layout.rollback", { workspaceId }, { timeoutMs: 30 * 60_000 });
			await db.update(item).set({ bundlePath: null }).where(eq(item.projectId, workspaceId));
			await setState(deps, workspaceId, { migrationState: "live", layoutVersion: 1 }, "rollback", error);
			await recordEvent(deps, { kind: "move_rolled_back", projectId: workspaceId, orgId: await orgOf(deps, workspaceId), detail: error });
			return { outcome: "rolled_back", moved, layoutVersion: 1, error };
		} catch (rollbackErr) {
			await setState(deps, workspaceId, { migrationState: "failed" }, "rollback", `${error}; the rollback failed too: ${message(rollbackErr)}`);
			await recordEvent(deps, { kind: "move_rolled_back", projectId: workspaceId, orgId: await orgOf(deps, workspaceId), detail: `${error}; the rollback failed too` });
			return { outcome: "failed", moved, layoutVersion: ws.layoutVersion, error };
		}
	} finally {
		void deps.chats?.drainWorkspace(workspaceId).catch(() => {});
	}
}

/** Attempts per project before the automatic pass leaves it to its owner (the route retries at any time). */
export const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [0, 30 * 60_000, 4 * 60 * 60_000];

/**
 * The background pass (env `LAYOUT_V2_MOVE`): `rehearse` rehearses every project on layout 1, `on` rehearses and moves
 * them, one project at a time, a few a pass. Projects whose computer is offline or too old wait for a later pass; a
 * project that failed is tried again with a backoff, `MAX_ATTEMPTS` times. Projects on v2 with items that have no
 * bundle yet are moved incrementally.
 *
 * Staged per org (DM44): an org's flag (`org_migration`) turns the move on for it while the instance only rehearses,
 * or keeps it to rehearsals while the instance moves everyone (`moveMode`). `off` here stops the pass for every org.
 */
export class LayoutMoves {
	private timer: (() => void) | null = null;
	private running: Promise<number> | null = null;
	/** Per project: attempts and when the next may start (this process; a restart starts the count again). */
	private readonly attempts = new Map<string, { n: number; next: number }>();

	constructor(
		private readonly deps: LayoutDeps & Pick<AppDeps, "env" | "scheduler">,
		private readonly perPass = 3,
	) {}

	start(): void {
		if (this.timer || this.deps.env.LAYOUT_V2_MOVE === "off") return;
		this.timer = this.deps.scheduler.every("layout-v2-move", 10 * 60_000, () => this.pass(), { firstMs: 120_000 });
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
	}

	/** Projects to look at: on layout 1, or on 2 with an item that has a folder and no bundle yet. */
	async candidates(): Promise<string[]> {
		const { db } = this.deps;
		const v1 = await db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(and(eq(workspace.layoutVersion, 1), or(eq(workspace.migrationState, "live"), eq(workspace.migrationState, "failed")), isNotNull(workspace.runnerId)));
		const v2 = await db
			.selectDistinct({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId })
			.from(workspace)
			.innerJoin(item, eq(item.projectId, workspace.id))
			.where(and(eq(workspace.layoutVersion, 2), eq(workspace.migrationState, "live"), isNotNull(item.slug), isNull(item.bundlePath), isNull(item.deletedAt)));
		const now = Date.now();
		// A project on v2 is only brought up to date where its org moves; rehearsing what was added helps nobody.
		const flags = await orgFlags(this.deps);
		return [...v1, ...v2.filter((w) => moveMode(this.deps.env.LAYOUT_V2_MOVE, flags.get(w.orgId)?.state ?? null) === "on")].filter((w) => !moveBlocker(this.deps, w.runnerId) && (this.attempts.get(w.id)?.next ?? 0) <= now && (this.attempts.get(w.id)?.n ?? 0) < MAX_ATTEMPTS).map((w) => w.id);
	}

	pass(): Promise<number> {
		this.running ??= (async () => {
			if (this.deps.env.LAYOUT_V2_MOVE === "off") return 0;
			let done = 0;
			const flags = await orgFlags(this.deps);
			for (const id of (await this.candidates()).slice(0, this.perPass)) {
				const mode = moveMode(this.deps.env.LAYOUT_V2_MOVE, flags.get((await orgOf(this.deps, id)) ?? "")?.state ?? null);
				const result = await migrateProjectLayout(this.deps, id, { rehearseOnly: mode === "rehearse" }).catch((err): LayoutMoveResult => ({ outcome: "failed", moved: 0, layoutVersion: 0, error: message(err) }));
				const ok = result.outcome === "moved" || result.outcome === "nothing" || result.outcome === "rehearsed";
				const n = (this.attempts.get(id)?.n ?? 0) + 1;
				// Only a move that moved is looked at again at once (what it could not bundle); a rehearsal, or a run with
				// nothing to do, waits the longest backoff.
				this.attempts.set(id, ok ? { n: 0, next: result.outcome === "moved" ? 0 : Date.now() + BACKOFF_MS.at(-1)! } : { n, next: Date.now() + (BACKOFF_MS[n] ?? BACKOFF_MS.at(-1)!) });
				console.log(JSON.stringify({ tag: "layout_v2_move", workspaceId: id, mode, outcome: result.outcome, moved: result.moved, error: result.error }));
				if (ok) done++;
			}
			return done;
		})().finally(() => {
			this.running = null;
		});
		return this.running;
	}
}

/** What the project's move looks like now, for the banner and the owner's page. */
export async function layoutStatus(deps: Pick<AppDeps, "db" | "links">, workspaceId: string) {
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId, layoutVersion: workspace.layoutVersion, migrationState: workspace.migrationState }).from(workspace).where(eq(workspace.id, workspaceId));
	if (!ws) throw notFound("project");
	const pending = (await deps.db.select({ id: item.id }).from(item).where(and(eq(item.projectId, workspaceId), isNotNull(item.slug), isNull(item.bundlePath), isNull(item.deletedAt))).limit(5000)).length;
	return { layoutVersion: ws.layoutVersion, migrationState: ws.migrationState, pendingItems: pending, blocker: moveBlocker(deps, ws.runnerId) };
}
