/**
 * Moving a chat's live run from one machine to another (DM34, W46; `protocol/run-move.ts`). The chat is held and its
 * agent stopped; the machine it ran on commits each checkout's work in progress to a WIP ref and packs it with the
 * CLI's session (`run.checkpoint`, `run.pack`); the API relays the archive into the target (`run.unpack`), which puts
 * the checkouts back with the work uncommitted again and the session unpacked (`run.restore`). From then on the chat's
 * turns run there: the newest `done` move of a chat is where it runs (`runLocation`). The project must be on both
 * machines (the home and its synced Primary copies), and both must report `capabilities.runMove`.
 *
 * Cancel is honoured until `resuming`: the archive is dropped and the run stays where it was. Any failure before
 * `done` leaves it there too: the checkpoint never touches the working tree it came from.
 *
 * Failover (`RunMoves.failoverPass`): when the machine a chat runs on misses heartbeats for 60 s, messages wait for
 * it, and the project's `[runs] fallback` names a machine that holds the project, the chat is moved there without its
 * work in progress (the old machine cannot pack it) and its owner is told.
 */
import { newId, notFound, RequestError } from "@yard/shared";
import type { RunMove as RunMoveDto, RunLocation, RunMoveTarget } from "@yard/shared/contract";
import type { RunMoveCheckout } from "@yard/shared/protocol";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { chat, chatQueue, container, containerRepo, machine, machineOrg, machineProject, project, repo, runMove, type RunMoveState, workspaceRepo } from "../../db/schema/index.ts";
import { run } from "../../db/schema/runs.ts";
import type { AppDeps } from "../../deps.ts";
import { publishProject } from "../realtime.ts";

export type RunMoveRow = typeof runMove.$inferSelect;

/** States a move is under way in. */
export const ACTIVE_MOVE_STATES = ["requested", "checkpointing", "transferring", "resuming"] as const satisfies readonly RunMoveState[];
/** Before this state a Cancel is honoured. */
const CANCELLABLE = new Set<RunMoveState>(["requested", "checkpointing", "transferring"]);
/** How long the machine a chat runs on may miss heartbeats before failover moves it. */
export const FAILOVER_AFTER_MS = 60_000;

/** The machine a chat's turns run on: where its newest finished move took it, else the project's home. */
export async function runLocation(db: Db, chatId: string, homeRunnerId: string): Promise<string> {
	const [last] = await db
		.select({ to: runMove.toRunnerId })
		.from(runMove)
		.where(and(eq(runMove.chatId, chatId), eq(runMove.state, "done")))
		.orderBy(desc(runMove.createdAt))
		.limit(1);
	return last?.to ?? homeRunnerId;
}

export const runMoveDto = (r: RunMoveRow): RunMoveDto => ({
	id: r.id,
	chatId: r.chatId,
	containerId: r.containerId,
	runId: r.runId,
	fromRunnerId: r.fromRunnerId,
	toRunnerId: r.toRunnerId,
	fromName: r.fromName,
	toName: r.toName,
	state: r.state,
	reason: r.reason,
	repos: (r.repos ?? []).map((c) => ({ repo: c.repo, branch: c.branch, dirty: c.dirty })),
	cancelRequested: r.cancelRequested,
	error: r.error,
	createdAt: r.createdAt.toISOString(),
	finishedAt: r.finishedAt?.toISOString() ?? null,
});

type Machine = { id: string; name: string; home: boolean; capable: boolean };

/** The machines a project's runs may move between: its home, and the Primary machines of its org that keep a copy. */
async function projectMachines(db: Db, workspaceId: string): Promise<{ homeId: string | null; machines: Machine[] }> {
	const [ws] = await db.select({ homeId: project.runnerId, orgId: project.orgId }).from(project).where(eq(project.id, workspaceId));
	if (!ws) return { homeId: null, machines: [] };
	const peers = await db
		.select({ id: machineProject.machineId })
		.from(machineProject)
		.innerJoin(machineOrg, and(eq(machineOrg.machineId, machineProject.machineId), eq(machineOrg.orgId, ws.orgId)))
		.where(and(eq(machineProject.projectId, workspaceId), eq(machineProject.keep, true), eq(machineOrg.role, "primary")));
	const ids = [...new Set([...(ws.homeId ? [ws.homeId] : []), ...peers.map((p) => p.id)])];
	const rows = ids.length ? await db.select({ id: machine.id, name: machine.name, displayName: machine.displayName, capabilities: machine.capabilities }).from(machine).where(inArray(machine.id, ids)) : [];
	const machines = rows.map((m) => ({ id: m.id, name: m.displayName ?? m.name, home: m.id === ws.homeId, capable: !!m.capabilities?.runMove }));
	machines.sort((a, b) => Number(b.home) - Number(a.home) || a.name.localeCompare(b.name));
	return { homeId: ws.homeId, machines };
}

type MoveDeps = Pick<AppDeps, "db" | "links" | "broker"> & {
	chats: { holdForMove(chatId: string, timeoutMs?: number): Promise<{ turnId: string | null }>; releaseMove(chatId: string): void };
	scheduler?: AppDeps["scheduler"];
};
/** Tells a chat's owner about a failover (an inbox notification). */
type Notifier = (input: { userId: string; workspaceId: string; containerId: string | null; title: string; body: string }) => Promise<void>;

export class RunMoves {
	private readonly running = new Map<string, Promise<void>>();
	private timer: (() => void) | null = null;

	constructor(
		private readonly deps: MoveDeps,
		private readonly notify?: Notifier,
	) {}

	/** Whether a machine can take part in a move: connected, and new enough (reports the live capability over the stored one). */
	private capable(m: Machine): boolean {
		return this.deps.links.capabilities(m.id)?.runMove ?? m.capable;
	}

	/** Where a chat runs, the move under way, and where it could go: the status bar's data. */
	async location(chatRow: { id: string; workspaceId: string }): Promise<RunLocation> {
		const { db, links } = this.deps;
		const { homeId, machines } = await projectMachines(db, chatRow.workspaceId);
		const current = homeId ? await runLocation(db, chatRow.id, homeId) : null;
		const moves = await db.select().from(runMove).where(eq(runMove.chatId, chatRow.id)).orderBy(desc(runMove.createdAt)).limit(5);
		const moving = moves.find((m) => (ACTIVE_MOVE_STATES as readonly string[]).includes(m.state)) ?? null;
		const last = moves.find((m) => !(ACTIVE_MOVE_STATES as readonly string[]).includes(m.state)) ?? null;
		const here = machines.find((m) => m.id === current) ?? null;
		const hereOnline = !!current && links.isOnline(current);
		const targets: RunMoveTarget[] = machines.map((m) => {
			const online = links.isOnline(m.id);
			const isCurrent = m.id === current;
			const disabledReason = isCurrent ? "It runs here." : !this.capable(m) ? `Update ${m.name} to move runs` : !online ? `${m.name} is offline` : null;
			return { runnerId: m.id, name: m.name, online, home: m.home, current: isCurrent, canMove: !disabledReason, disabledReason };
		});
		const disabledReason = moving
			? "A move is under way."
			: here && !this.capable(here)
				? `Update ${here.name} to move runs`
				: !hereOnline
					? `${here?.name ?? "The computer this runs on"} is offline`
					: !targets.some((t) => t.canMove)
						? targets.length > 1
							? (targets.find((t) => !t.current)?.disabledReason ?? "No other computer holds this project.")
							: "No other computer holds this project."
						: null;
		return {
			runnerId: current,
			name: here?.name ?? null,
			online: hereOnline,
			home: !!current && current === homeId,
			moving: moving ? runMoveDto(moving) : null,
			last: last ? runMoveDto(last) : null,
			targets,
			canMove: !disabledReason,
			disabledReason,
		};
	}

	async list(chatId: string): Promise<RunMoveRow[]> {
		return this.deps.db.select().from(runMove).where(eq(runMove.chatId, chatId)).orderBy(desc(runMove.createdAt)).limit(50);
	}

	/** Starts moving a chat's run to `toRunnerId`; the move runs in the background and is announced as `run.move`. */
	async start(chatRow: { id: string; workspaceId: string; containerId: string | null }, toRunnerId: string, by: { userId: string | null; reason?: "manual" | "failover"; runId?: string | null }): Promise<RunMoveRow> {
		const { db, links } = this.deps;
		const { homeId, machines } = await projectMachines(db, chatRow.workspaceId);
		if (!homeId) throw new RequestError(409, "runner_offline", "This project has no computer.");
		const to = machines.find((m) => m.id === toRunnerId);
		if (!to) throw notFound("runner_not_found");
		const fromId = await runLocation(db, chatRow.id, homeId);
		const from = machines.find((m) => m.id === fromId) ?? { id: fromId, name: "the old computer", home: false, capable: false };
		if (to.id === fromId) throw new RequestError(409, "run_here", `This chat already runs on ${to.name}.`);
		if (!this.capable(from)) throw new RequestError(409, "runner_outdated", `Update ${from.name} to move runs`);
		if (!this.capable(to)) throw new RequestError(409, "runner_outdated", `Update ${to.name} to move runs`);
		if (!links.isOnline(fromId)) throw new RequestError(409, "runner_offline", `${from.name} is offline.`);
		if (!links.isOnline(to.id)) throw new RequestError(409, "runner_offline", `${to.name} is offline.`);
		const [active] = await db.select({ id: runMove.id }).from(runMove).where(and(eq(runMove.chatId, chatRow.id), inArray(runMove.state, [...ACTIVE_MOVE_STATES])));
		if (active || this.running.has(chatRow.id)) throw new RequestError(409, "run_moving", "This chat's run is moving already.");
		const [row] = await db
			.insert(runMove)
			.values({ id: newId("rmv"), workspaceId: chatRow.workspaceId, chatId: chatRow.id, containerId: chatRow.containerId, runId: by.runId ?? null, fromRunnerId: fromId, toRunnerId: to.id, fromName: from.name, toName: to.name, reason: by.reason ?? "manual", requestedBy: by.userId })
			.returning();
		this.announce(row!);
		const job = this.run(row!).finally(() => this.running.delete(chatRow.id));
		this.running.set(chatRow.id, job);
		return row!;
	}

	/** Asks the move under way to stop. Honoured until it is `resuming`; after that it finishes. */
	async cancel(chatId: string): Promise<RunMoveRow> {
		const { db } = this.deps;
		const [active] = await db.select().from(runMove).where(and(eq(runMove.chatId, chatId), inArray(runMove.state, [...ACTIVE_MOVE_STATES]))).orderBy(desc(runMove.createdAt)).limit(1);
		if (!active) throw new RequestError(409, "no_move", "No move is under way.");
		if (!CANCELLABLE.has(active.state)) throw new RequestError(409, "move_resuming", "The run is resuming on the new computer already; it can no longer be cancelled.");
		const [row] = await db.update(runMove).set({ cancelRequested: true }).where(eq(runMove.id, active.id)).returning();
		this.announce(row!);
		return row!;
	}

	/** Waits for the move of a chat that is under way here (tests). */
	settled(chatId: string): Promise<void> {
		return this.running.get(chatId) ?? Promise.resolve();
	}

	private announce(r: RunMoveRow): void {
		publishProject(this.deps.broker, r.workspaceId, "run.move", { projectId: r.workspaceId, moveId: r.id, runId: r.runId ?? "", chatId: r.chatId, state: r.state, fromRunnerId: r.fromRunnerId ?? "", toRunnerId: r.toRunnerId ?? "", error: r.error });
	}

	private async set(id: string, values: Partial<typeof runMove.$inferInsert>): Promise<RunMoveRow> {
		const [row] = await this.deps.db.update(runMove).set(values).where(eq(runMove.id, id)).returning();
		this.announce(row!);
		return row!;
	}

	private async cancelled(id: string): Promise<boolean> {
		const [row] = await this.deps.db.select({ c: runMove.cancelRequested }).from(runMove).where(eq(runMove.id, id));
		return !!row?.c;
	}

	/** The pipeline: stop, checkpoint, transfer, resume, done; the run stays on `from` unless it reaches `done`. */
	private async run(row: RunMoveRow): Promise<void> {
		const { db, links, chats } = this.deps;
		const from = row.fromRunnerId!;
		const to = row.toRunnerId!;
		const base = { workspaceId: row.workspaceId, moveId: row.id };
		let ctr: { slug: string } | undefined;
		let resuming = false;
		try {
			const { turnId } = await chats.holdForMove(row.chatId);
			if (turnId) {
				// The run index row of the stopped turn (W40), when it has one: the Runs list shows the move on it.
				const [indexed] = await db.select({ id: run.id }).from(run).where(and(eq(run.sourceTable, "chat_turn"), eq(run.sourceId, `${row.chatId}:${turnId}`)));
				row = await this.set(row.id, { turnId, ...(indexed && !row.runId ? { runId: indexed.id } : {}) });
			}
			if (await this.cancelled(row.id)) return void (await this.stopHere(row, "cancelled", null));
			[ctr] = row.containerId ? await db.select({ slug: container.slug }).from(container).where(eq(container.id, row.containerId)) : [];
			// The project's own worktrees carry the run's work; direct and read-only checkouts are shared, not the run's.
			const repos = row.containerId
				? (
						await db
							.select({ slug: sql<string>`coalesce(nullif(${containerRepo.dir}, ''), ${repo.slug})`, mode: containerRepo.mode, readOnly: workspaceRepo.readOnly })
							.from(containerRepo)
							.innerJoin(repo, eq(repo.id, containerRepo.repoId))
							.leftJoin(workspaceRepo, and(eq(workspaceRepo.repoId, containerRepo.repoId), eq(workspaceRepo.workspaceId, row.workspaceId)))
							.where(eq(containerRepo.containerId, row.containerId))
					)
						.filter((r) => r.mode === "worktree" && !r.readOnly)
						.map((r) => r.slug)
				: [];
			const target = { ...base, chatId: row.chatId, ...(ctr ? { container: ctr.slug } : {}) };
			const ref = `refs/yard/wip/${ctr?.slug ?? "chat"}/${row.id}`;
			await this.set(row.id, { state: "checkpointing", wipRef: ref });
			const point = await links.call(from, "run.checkpoint", { ...target, ref, repos: ctr ? repos : [] }, { timeoutMs: 5 * 60_000 });
			await this.set(row.id, { repos: point.checkouts });
			if (await this.cancelled(row.id)) return void (await this.stopHere(row, "cancelled", null));
			await this.set(row.id, { state: "transferring" });
			await this.relay(from, to, base);
			if (await this.cancelled(row.id)) return void (await this.stopHere(row, "cancelled", null));
			resuming = true;
			await this.set(row.id, { state: "resuming" });
			const checkouts: RunMoveCheckout[] = point.checkouts;
			await links.call(to, "run.restore", { ...target, ref, checkouts }, { timeoutMs: 5 * 60_000 });
			await this.set(row.id, { state: "done", finishedAt: new Date() });
			void links.call(from, "run.discard", base).catch(() => {});
			void links.call(to, "run.discard", base).catch(() => {});
			console.log(JSON.stringify({ tag: "run_moved", moveId: row.id, chatId: row.chatId, from, to, checkouts: point.checkouts.length }));
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			console.error(JSON.stringify({ tag: "run_move_failed", moveId: row.id, chatId: row.chatId, resuming, error: message }));
			await this.stopHere(row, "failed", message).catch(() => {});
		} finally {
			chats.releaseMove(row.chatId);
		}
	}

	/** Ends a move that did not finish: the archive goes on both machines and the run stays where it was. */
	private async stopHere(row: RunMoveRow, state: "cancelled" | "failed", error: string | null): Promise<void> {
		const base = { workspaceId: row.workspaceId, moveId: row.id };
		for (const id of [row.fromRunnerId, row.toRunnerId]) if (id && this.deps.links.isOnline(id)) await this.deps.links.call(id, "run.discard", base).catch(() => {});
		await this.set(row.id, { state, error, finishedAt: new Date() });
	}

	/** Relays `run.pack` from one machine into `run.unpack` on the other, as `workspace.export`/`import` are. */
	private async relay(fromId: string, toId: string, params: { workspaceId: string; moveId: string }): Promise<number> {
		const { links } = this.deps;
		const out = await links.openStream(fromId, "run.pack", params, { timeoutMs: 180_000 });
		const into = await links.openStream(toId, "run.unpack", params, { timeoutMs: 180_000 }).catch((err) => {
			out.close();
			throw err;
		});
		return new Promise<number>((resolve, reject) => {
			let settled = false;
			const settle = (error: Error | null, bytes = 0) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				out.close();
				into.close();
				if (error) reject(error);
				else resolve(bytes);
			};
			const timer = setTimeout(() => settle(new Error("the transfer took longer than 30 minutes")), 30 * 60_000);
			timer.unref?.();
			out.onData((chunk) => {
				const c = chunk as { type?: string; message?: string };
				if (c.type === "data") into.write(chunk);
				else if (c.type === "end") into.write({ type: "end" });
				else if (c.type === "error") settle(new Error(c.message ?? "the old computer could not pack the run"));
			});
			into.onData((chunk) => {
				const c = chunk as { type?: string; message?: string; bytes?: number };
				if (c.type === "ack") out.write(chunk);
				else if (c.type === "done") settle(null, c.bytes ?? 0);
				else if (c.type === "error") settle(new Error(c.message ?? "the new computer could not unpack the run"));
			});
			out.onEnd((info) => {
				if (info.error) settle(new Error("the old computer disconnected during the transfer"));
			});
			into.onEnd((info) => {
				// The final chunk and the end arrive together; let the chunk win.
				setTimeout(() => settle(new Error(info.error ? "the new computer disconnected during the transfer" : "the transfer ended early")), 50);
			});
		});
	}

	/** Starts the failover pass (every 30 s, on the leader). */
	startFailover(): void {
		if (this.timer || !this.deps.scheduler) return;
		this.timer = this.deps.scheduler.every("run-move-failover", 30_000, () => this.failoverPass(), { firstMs: 60_000 });
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
	}

	/**
	 * Failover: chats with messages waiting whose machine stopped answering over `FAILOVER_AFTER_MS` ago, in projects
	 * whose `[runs] fallback` names another machine that holds the project and is online. Each moves there without its
	 * work in progress (a `done` move with no checkouts; `reason: failover`), and its owner is told.
	 */
	async failoverPass(now = new Date()): Promise<number> {
		const { db, links } = this.deps;
		const waiting = await db
			.selectDistinct({ chatId: chat.id, workspaceId: chat.workspaceId, containerId: chat.containerId, userId: chat.userId, homeId: project.runnerId, runs: project.runs })
			.from(chatQueue)
			.innerJoin(chat, eq(chat.id, chatQueue.chatId))
			.innerJoin(project, eq(project.id, chat.workspaceId))
			.where(and(isNull(chatQueue.heldBy), sql`${project.runs} ->> 'fallback' is not null`));
		let moved = 0;
		for (const c of waiting) {
			if (!c.homeId || this.running.has(c.chatId)) continue;
			const fromId = await runLocation(db, c.chatId, c.homeId);
			if (links.isOnline(fromId)) continue;
			const [seen] = await db.select({ at: machine.lastSeenAt }).from(machine).where(and(eq(machine.id, fromId), lt(machine.lastSeenAt, new Date(now.getTime() - FAILOVER_AFTER_MS))));
			if (!seen) continue;
			const { machines } = await projectMachines(db, c.workspaceId);
			const decision = failoverTarget({ fromId, fallback: c.runs?.fallback ?? null, homeId: c.homeId, machines: machines.map((m) => ({ ...m, online: links.isOnline(m.id) })) });
			if (!decision) continue;
			const [active] = await db.select({ id: runMove.id }).from(runMove).where(and(eq(runMove.chatId, c.chatId), inArray(runMove.state, [...ACTIVE_MOVE_STATES])));
			if (active) continue;
			const from = machines.find((m) => m.id === fromId);
			const [row] = await db
				.insert(runMove)
				.values({ id: newId("rmv"), workspaceId: c.workspaceId, chatId: c.chatId, containerId: c.containerId, fromRunnerId: fromId, toRunnerId: decision.id, fromName: from?.name ?? "the old computer", toName: decision.name, state: "done", reason: "failover", repos: [], error: "Moved without its uncommitted work: the old computer stopped answering.", finishedAt: now })
				.returning();
			this.announce(row!);
			moved++;
			console.warn(JSON.stringify({ tag: "run_failover", moveId: row!.id, chatId: c.chatId, from: fromId, to: decision.id }));
			if (c.userId) await this.notify?.({ userId: c.userId, workspaceId: c.workspaceId, containerId: c.containerId, title: `${from?.name ?? "A computer"} stopped answering`, body: `Moved the chat's run to ${decision.name}. Work it had not committed stayed on ${from?.name ?? "the old computer"}.` }).catch(() => {});
			this.deps.chats.releaseMove(c.chatId);
		}
		return moved;
	}
}

/** Where a failover moves a run: the machine `[runs] fallback` names (or the home for `own_machine`), if it holds the project and is online. */
export function failoverTarget(input: { fromId: string; fallback: string | null; homeId: string; machines: { id: string; name: string; online: boolean }[] }): { id: string; name: string } | null {
	if (!input.fallback || input.fallback === "remote_box") return null;
	const target = input.fallback === "own_machine" ? input.machines.find((m) => m.id === input.homeId) : (input.machines.find((m) => m.id === input.fallback) ?? input.machines.find((m) => m.name === input.fallback));
	if (!target || target.id === input.fromId || !target.online) return null;
	return { id: target.id, name: target.name };
}
