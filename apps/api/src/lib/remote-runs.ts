/**
 * Remote runs (docs/runner.md → Remote runs): a project says what it needs from a machine (`yard needs set`), a person
 * picks one of the org's runners that could meet it, and `yard remote run` runs commands there against the worktrees'
 * current state. The workspace, its files and the agent stay where they are.
 *
 * The API never runs anything itself. It packs the worktrees on the workspace's runner (`container.sourceArchive`)
 * into the org bucket, hands the target runner signed URLs (`remote.run`), follows the run by its events, and has the
 * workspace's runner unpack the output into the project (`container.remoteArtifacts`).
 *
 * Which runners are offered: the org's own, official ones, the viewer's personal runners, and any runner the workspace
 * already allows; never edge runners or the workspace's own runner. A runner takes runs from exactly the workspaces
 * that allow it (`workspace_runner`): in Workspace settings → Runners, or with Connect on a project's Needs card. Any
 * editor of the workspace may allow an org or official runner; a personal runner only its owner.
 */
import { canEditWorkspace, isRemoteRunDone, needKey, needLabel, newId, type Need, REMOTE_OUTPUT_MAX_BYTES, REMOTE_RUN_DEFAULT_MINUTES, REMOTE_RUNS_PER_PROJECT, type RemoteRunState, RequestError, runnerMeets, runnerMissingFix, runnerNeedState, runnerOs } from "@yard/shared";
import type { ProjectNeeds, RemoteRunDto, RemoteRunner, RemoteRunLog, WorkspaceRunners } from "@yard/shared/contract";
import { channels, type RemoteLogLine, type RemoteRunStatus, type RunnerCapabilities } from "@yard/shared/protocol";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { container, remoteRun, runner, runnerNeedCheck, user, workspace, workspaceRunner } from "../db/schema/index.ts";
import { keys } from "./storage.ts";
import { reportRun, statusOf } from "./runs/ingest.ts";
import { OVER_RUN_MINUTES, runLimit } from "./runs-on.ts";
import { runnerKind } from "./workspace-scope.ts";
import { meterRemoteRun } from "./billing/metering.ts";

type ContainerRow = typeof container.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;
type RunRow = typeof remoteRun.$inferSelect;

/** How much of a run's output the API keeps with it: the last lines, at most this many characters. */
export const REMOTE_LOG_MAX_CHARS = 256 * 1024;
/** Packing the worktrees on the workspace's runner. */
const PACK_TIMEOUT_MS = 10 * 60_000;
/** A source archive may be this large (as for hosted apps). */
const SOURCE_MAX_BYTES = 512 * 1024 * 1024;
/** After its own timeout, how long a run may stay silent before Yard gives up on its runner. */
const WATCHDOG_GRACE_MS = 5 * 60_000;

/** Who asks, and what they may do in the workspace. */
export interface RemoteActor {
	userId: string;
	role: Parameters<typeof canEditWorkspace>[0];
}

const platformOf = (caps: RunnerCapabilities | null): string => {
	if (!caps) return "unknown";
	const os = runnerOs(caps);
	const name = os === "macos" ? "macOS" : os === "windows" ? "Windows" : os === "linux" ? "Linux" : caps.os;
	return `${name} · ${caps.driver === "docker" ? "docker" : "direct"}${caps.gpu.length ? " · GPU" : ""}${caps.kvm ? " · KVM" : ""}`;
};

/** "16 CPU · 32 GB · real screen": the second line of a runner row. */
const specOf = (caps: RunnerCapabilities | null): string => {
	if (!caps) return "Waiting for its first connection";
	const parts = [`${caps.cpus} CPU`, `${Math.round(caps.memBytes / 2 ** 30)} GB`];
	if (caps.gpu.length) parts.push("GPU");
	if (caps.driver === "process" && caps.display) parts.push("real screen");
	return parts.join(" · ");
};

type AllowanceRow = typeof workspaceRunner.$inferSelect;
/** How an allowance applies to a project: the whole workspace, this project only, or not to it (another project's). */
const allowedFor = (a: AllowanceRow | undefined, containerId: string | null): "workspace" | "project" | null =>
	!a ? null : a.containerId === null ? "workspace" : a.containerId === containerId ? "project" : null;

export class RemoteRuns {
	/** Writes to one run, in order: log lines and its status arrive as separate events. */
	private readonly chains = new Map<string, Promise<unknown>>();
	private readonly watchdogs = new Map<string, ReturnType<typeof setTimeout>>();
	/** Runs whose time limit is their project's `max_minutes` (DM35): stopping at it reads "Over run-minutes". */
	private readonly capped = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.on("remote.log", (runnerId, p) => void this.serial(p.runId, () => this.onLog(runnerId, p.runId, p.lines)));
		this.deps.links.on("remote.status", (runnerId, p) => void this.serial(p.runId, () => this.onStatus(runnerId, p)));
	}

	private serial(runId: string, fn: () => Promise<unknown>): Promise<unknown> {
		const next = (this.chains.get(runId) ?? Promise.resolve())
			.then(fn)
			.catch((err) => console.error(JSON.stringify({ tag: "remote_run_event_failed", runId, error: String(err instanceof Error ? err.message : err) })));
		this.chains.set(runId, next);
		void next.finally(() => {
			if (this.chains.get(runId) === next) this.chains.delete(runId);
		});
		return next;
	}

	// ── Runners ────────────────────────────────────────────────────────────

	/**
	 * The runners this person could send the project's commands to, with where each stands for the need. Without a
	 * need, every runner counts as matching (only whether it accepts runs is said).
	 */
	async eligibleRunners(ws: Pick<WorkspaceRow, "id" | "orgId" | "runnerId">, need: Need | null, userId: string, containerId: string | null = null): Promise<RemoteRunner[]> {
		const { db, links } = this.deps;
		const allowances = await db.select().from(workspaceRunner).where(eq(workspaceRunner.workspaceId, ws.id));
		const allowedIds = allowances.map((a) => a.runnerId);
		const rows = await db
			.select()
			.from(runner)
			.where(
				and(
					or(
						and(eq(runner.scope, "org"), eq(runner.orgId, ws.orgId)),
						eq(runner.scope, "official"),
						and(eq(runner.scope, "personal"), eq(runner.ownerId, userId)),
						allowedIds.length ? inArray(runner.id, allowedIds) : undefined,
					),
					eq(runner.hostingEdge, false),
				),
			);
		const candidates = rows.filter((r) => r.id !== ws.runnerId);
		const allowance = new Map(allowances.map((a) => [a.runnerId, a]));
		const key = need ? needKey(need) : null;
		const checks = key && candidates.length ? await db.select().from(runnerNeedCheck).where(and(inArray(runnerNeedCheck.runnerId, candidates.map((r) => r.id)), eq(runnerNeedCheck.needKey, key))) : [];
		const confirmed = new Map(checks.map((c) => [c.runnerId, c.confirmedAt]));
		return candidates
			.map((r): RemoteRunner => {
				const caps = links.capabilities(r.id) ?? r.capabilities ?? null;
				const meets = caps ? (need ? runnerMeets(caps, need) : { ok: true, missing: [] }) : { ok: false, missing: ["has never connected"] };
				const proved = confirmed.get(r.id) ?? null;
				const allowed = allowedFor(allowance.get(r.id), containerId);
				const state = runnerNeedState({ meets, allowed: !!allowed, confirmed: !!proved });
				return {
					id: r.id,
					name: r.name,
					kind: runnerKind(r),
					online: links.isOnline(r.id),
					state,
					missing: meets.missing,
					fix: caps && !meets.ok ? runnerMissingFix(caps, meets.missing) : null,
					confirmedAt: state === "confirmed" && proved ? proved.toISOString() : null,
					platform: platformOf(caps),
					outdated: !!caps && !caps.remoteRuns,
					allowed,
					spec: specOf(caps),
				};
			})
			.sort((a, b) => rank(a) - rank(b) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
	}

	/** Whether the workspace's own runner meets the need (then nothing has to run elsewhere). */
	metHere(ws: Pick<WorkspaceRow, "runnerId">, need: Need): boolean {
		const caps = ws.runnerId ? this.deps.links.capabilities(ws.runnerId) : null;
		return !!caps && runnerMeets(caps, need).ok;
	}

	async needsOf(ws: WorkspaceRow, ctr: ContainerRow, actor: RemoteActor): Promise<ProjectNeeds> {
		const need = ctr.needs ?? null;
		const runners = await this.eligibleRunners(ws, need, actor.userId, ctr.id);
		const chosen = ctr.remoteRunnerId ? ((await this.deps.db.select({ id: runner.id, name: runner.name }).from(runner).where(eq(runner.id, ctr.remoteRunnerId)))[0] ?? null) : null;
		return {
			need,
			needKey: need ? needKey(need) : null,
			needLabel: need ? needLabel(need) : null,
			metHere: need ? this.metHere(ws, need) : false,
			chosen,
			runners,
			canChoose: canEditWorkspace(actor.role),
		};
	}

	// ── The need ────────────────────────────────────────────────────────────

	/**
	 * Saves what the project needs. A need it did not have before is said once in the project's chat, as a Needs card;
	 * declaring the same need again changes nothing there.
	 */
	async setNeed(ws: WorkspaceRow, ctr: ContainerRow, need: Need, actor: RemoteActor): Promise<{ needKey: string; posted: boolean; metHere: boolean; chosen: string | null }> {
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change what its projects need.");
		const key = needKey(need);
		const before = ctr.needs ? needKey(ctr.needs) : null;
		await this.deps.db.update(container).set({ needs: need }).where(eq(container.id, ctr.id));
		const metHere = this.metHere(ws, need);
		let posted = false;
		if (before !== key) {
			const row = await this.deps.chats.primary(ws.id, ctr.id, ctr.createdBy);
			if (!row.closedAt) {
				const text = metHere ? `This project needs a ${needLabel(need)}: this workspace's computer already has it.` : `This project needs a ${needLabel(need)} to check its work. Connect a computer that fits, or connect a new machine.`;
				await this.deps.chats.post(row, { role: "system", text, meta: { actions: [{ kind: "needs", need }] } });
				posted = true;
			}
		}
		this.publishNeeds(ctr.id);
		// The picked runner, else one the workspace already allows that fits and is online: runs go there without asking.
		const picked = ctr.remoteRunnerId ? ((await this.deps.db.select({ name: runner.name }).from(runner).where(eq(runner.id, ctr.remoteRunnerId)))[0]?.name ?? null) : null;
		const allowed = picked ? null : (await this.eligibleRunners(ws, need, actor.userId, ctr.id)).find((r) => (r.state === "confirmed" || r.state === "reported") && r.online && !r.outdated);
		return { needKey: key, posted, metHere, chosen: picked ?? allowed?.name ?? null };
	}

	/**
	 * Connect on the Needs card: allows the runner in the workspace (or for this project only) and picks it for
	 * `yard remote run` (null: none). Said in the chat; the agent is told on its next turn (the prompt names the runner).
	 */
	async chooseRunner(ws: WorkspaceRow, ctr: ContainerRow, runnerId: string | null, actor: RemoteActor, scope: "workspace" | "project" = "workspace"): Promise<{ id: string; name: string } | null> {
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot pick a computer for its projects.");
		let chosen: { id: string; name: string } | null = null;
		if (runnerId) {
			const found = await this.allow(ws, runnerId, scope === "project" ? ctr.id : null, actor, "chat");
			chosen = { id: found.id, name: found.name };
		}
		await this.deps.db.update(container).set({ remoteRunnerId: chosen?.id ?? null }).where(eq(container.id, ctr.id));
		const row = await this.deps.chats.primary(ws.id, ctr.id, ctr.createdBy);
		if (!row.closedAt)
			await this.deps.chats.post(row, {
				role: "system",
				text: chosen ? `${chosen.name} is allowed ${scope === "project" ? "for this project" : `in ${ws.name}`}: \`yard remote run -- <command>\` runs there.` : "No computer is picked for remote runs any more.",
			});
		this.publishNeeds(ctr.id);
		return chosen;
	}

	/** Clears what the project needs, and the runner it picked. */
	async clearNeed(ctr: ContainerRow): Promise<void> {
		await this.deps.db.update(container).set({ needs: null, remoteRunnerId: null }).where(eq(container.id, ctr.id));
		this.publishNeeds(ctr.id);
	}

	// ── Allowed runners (Workspace settings → Runners) ─────────────────────

	/**
	 * Allows a runner in a workspace (`containerId`: for that project only). Any editor may allow the organization's
	 * runners and official ones; a personal runner only its owner, unless the workspace already allows it.
	 */
	async allow(ws: WorkspaceRow, runnerId: string, containerId: string | null, actor: RemoteActor, source: "settings" | "chat" | "connect"): Promise<RemoteRunner> {
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot allow computers in it.");
		if (runnerId === ws.runnerId) throw new RequestError(409, "runner_is_home", "This is the workspace's own computer: its projects already run there.");
		const offered = await this.eligibleRunners(ws, null, actor.userId);
		const found = offered.find((r) => r.id === runnerId);
		if (!found) throw new RequestError(404, "runner_not_found", "There is no such computer you can use in this workspace.");
		if (containerId) {
			const [ctr] = await this.deps.db.select({ id: container.id }).from(container).where(and(eq(container.id, containerId), eq(container.workspaceId, ws.id)));
			if (!ctr) throw new RequestError(404, "container_not_found", "There is no such project in this workspace.");
		}
		const { db } = this.deps;
		const [existing] = await db.select().from(workspaceRunner).where(and(eq(workspaceRunner.workspaceId, ws.id), eq(workspaceRunner.runnerId, runnerId)));
		if (!existing) await db.insert(workspaceRunner).values({ workspaceId: ws.id, runnerId, containerId, addedBy: actor.userId, source }).onConflictDoNothing();
		// Widening a project-only allowance to the whole workspace; never narrowing one by allowing it again for a project.
		else if (existing.containerId && existing.containerId !== containerId) await db.update(workspaceRunner).set({ containerId: null }).where(and(eq(workspaceRunner.workspaceId, ws.id), eq(workspaceRunner.runnerId, runnerId)));
		this.publishWorkspace(ws.id);
		return found;
	}

	/** Takes a runner's allowance away; projects that picked it stop sending runs there. */
	async disallow(ws: WorkspaceRow, runnerId: string, actor: RemoteActor): Promise<void> {
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its computers.");
		const { db } = this.deps;
		const gone = await db.delete(workspaceRunner).where(and(eq(workspaceRunner.workspaceId, ws.id), eq(workspaceRunner.runnerId, runnerId))).returning();
		if (!gone.length) throw new RequestError(404, "runner_not_found", "This workspace does not allow that computer.");
		const picked = await db.update(container).set({ remoteRunnerId: null }).where(and(eq(container.workspaceId, ws.id), eq(container.remoteRunnerId, runnerId))).returning({ id: container.id });
		for (const p of picked) this.publishNeeds(p.id);
		this.publishWorkspace(ws.id);
	}

	/** The workspace's home runner, the runners it allows and the ones the viewer could allow. */
	async workspaceRunners(ws: WorkspaceRow, actor: RemoteActor): Promise<WorkspaceRunners> {
		const { db, links } = this.deps;
		const allowances = await db
			.select({ a: workspaceRunner, title: container.title })
			.from(workspaceRunner)
			.leftJoin(container, eq(container.id, workspaceRunner.containerId))
			.where(eq(workspaceRunner.workspaceId, ws.id))
			.orderBy(workspaceRunner.createdAt);
		const offered = await this.eligibleRunners(ws, null, actor.userId);
		const byId = new Map(offered.map((r) => [r.id, r]));
		let home: RemoteRunner | null = null;
		if (ws.runnerId) {
			const [h] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			if (h) {
				const caps = links.capabilities(h.id) ?? h.capabilities ?? null;
				home = { id: h.id, name: h.name, kind: runnerKind(h), online: links.isOnline(h.id), state: "reported", missing: [], confirmedAt: null, platform: platformOf(caps), outdated: false, allowed: "workspace", spec: specOf(caps) };
			}
		}
		const names = await this.names(allowances.flatMap(({ a }) => (a.addedBy ? [a.addedBy] : [])));
		return {
			home,
			allowed: allowances.flatMap(({ a, title }) => {
				const r = byId.get(a.runnerId);
				if (!r) return [];
				return [{ runner: { ...r, allowed: a.containerId ? ("project" as const) : ("workspace" as const) }, containerId: a.containerId, containerTitle: title ?? null, source: a.source, addedBy: a.addedBy ? (names.get(a.addedBy) ?? null) : null, createdAt: a.createdAt.toISOString() }];
			}),
			candidates: offered.filter((r) => !r.allowed),
			canEdit: canEditWorkspace(actor.role),
		};
	}

	private publishWorkspace(workspaceId: string): void {
		this.deps.broker.publish(channels.workspace(workspaceId), "workspace.runners", { workspaceId });
	}

	private publishNeeds(containerId: string): void {
		this.deps.broker.publish(channels.container(containerId), "remote.run", { containerId, needs: true });
	}

	// ── Runs ───────────────────────────────────────────────────────────────

	/**
	 * Starts a command (or a probe) on the project's chosen runner, or `runnerId` for a probe from the picker. Refuses
	 * before anything is packed: a runner the person may not use, one that is offline, outdated, does not take runs or
	 * does not meet the need, too many runs at once, or no storage bucket.
	 */
	async start(ws: WorkspaceRow, ctr: ContainerRow, input: { command: string; probe?: boolean; runnerId?: string; timeoutMinutes?: number }, actor: RemoteActor): Promise<RemoteRunDto> {
		const { db, links, storage } = this.deps;
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot start runs for its projects.");
		if (ctr.closedAt) throw new RequestError(409, "project_closed", "This project is closed.");
		const probe = !!input.probe;
		const need = ctr.needs ?? null;
		if (probe && !need) throw new RequestError(409, "no_need", "This project has not said what it needs yet (yard needs set), so there is nothing to probe for.");
		const offered = await this.eligibleRunners(ws, need, actor.userId, ctr.id);
		// Without a pick, the first runner the workspace allows that fits and is online (they are ranked best first).
		const targetId = input.runnerId ?? ctr.remoteRunnerId ?? offered.find((r) => (r.state === "confirmed" || r.state === "reported") && r.online && !r.outdated)?.id;
		if (!targetId) {
			const names = offered.filter((r) => r.state === "not-allowed").map((r) => r.name);
			throw new RequestError(409, "needs_runner", `This workspace allows no computer that fits this project's need. A person presses Connect on the Needs card in the project's chat${names.length ? `; computers that fit: ${names.join(", ")}` : "; no computer fits yet: they can connect a new machine there"}.`);
		}
		const target = offered.find((r) => r.id === targetId);
		if (!target) throw new RequestError(404, "runner_not_found", "The computer picked for this project is not one you can use: pick another on the Needs card.");
		if (!target.online) throw new RequestError(409, "runner_offline", `${target.name} is offline: start it, or pick another computer.`);
		if (target.outdated) throw new RequestError(409, "runner_update_required", `${target.name} is too old to take remote runs: update it (yard update).`);
		if (target.state === "not-allowed") throw new RequestError(409, "runner_not_allowed", `${target.name} is not allowed in this workspace. A person presses Connect on the Needs card, or allows it in Workspace settings → Computers.`);
		if (target.state === "missing") {
			const fix = target.fix ? ` ${target.fix}.` : "";
			throw new RequestError(409, "need_not_met", `${target.name} does not meet this project's need: ${target.missing.join(", ")}.${fix}`);
		}
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so the project's files cannot be packed.");
		const running = await db.select({ id: remoteRun.id }).from(remoteRun).where(and(eq(remoteRun.containerId, ctr.id), inArray(remoteRun.state, ["queued", "running"])));
		if (running.length >= REMOTE_RUNS_PER_PROJECT) throw new RequestError(409, "too_many_runs", `This project already has ${running.length} remote runs going; wait for one to end, or cancel it (yard remote cancel <run>).`);

		const runId = newId("rrn");
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const outputPut = await storage.sign(where, "PUT", keys.remoteOutput(ws.orgId, runId), 3 * 3600);
		if (!outputPut) throw new RequestError(409, "storage_required", "Remote runs travel through a storage bucket: set one up in Settings → Storage.");

		const limit = runLimit(ws.runs ?? null, input.timeoutMinutes, REMOTE_RUN_DEFAULT_MINUTES);
		const timeoutMinutes = limit.minutes;
		if (limit.capped) this.capped.add(runId);
		const [row] = await db
			.insert(remoteRun)
			.values({ id: runId, workspaceId: ws.id, containerId: ctr.id, runnerId: target.id, runnerName: target.name, needKey: need ? needKey(need) : "run:any", command: probe ? "(probe)" : input.command, probe, startedBy: actor.userId, state: "queued" })
			.returning();
		this.publish(row!);

		try {
			const sources = probe ? [] : await this.pack(ws, ctr, runId);
			await links.call(
				target.id,
				"remote.run",
				{ runId, need: need ?? { desktop: false, why: "" }, command: probe ? "" : input.command, timeoutMs: timeoutMinutes * 60_000, sources, outputUrl: outputPut, maxOutputBytes: REMOTE_OUTPUT_MAX_BYTES, probe },
				{ timeoutMs: 60_000 },
			);
		} catch (err) {
			const message = err instanceof RequestError ? err.message : String(err instanceof Error ? err.message : err);
			await this.finish(runId, { state: "error", exitCode: null, error: message });
			if (err instanceof RequestError) throw new RequestError(err.status === 404 ? 409 : err.status, err.code, message);
			throw err;
		}
		const [started] = await db.update(remoteRun).set({ state: "running" }).where(and(eq(remoteRun.id, runId), eq(remoteRun.state, "queued"))).returning();
		if (started) this.publish(started);
		this.watch(runId, timeoutMinutes * 60_000 + WATCHDOG_GRACE_MS);
		return this.toDto(started ?? row!);
	}

	/**
	 * Packs each worktree of the project on the workspace's runner into the bucket and signs a GET for the target. A
	 * source too large, or no bucket, refuses the run before anything is sent.
	 */
	private async pack(ws: WorkspaceRow, ctr: ContainerRow, runId: string): Promise<{ repo: string; url: string; sha: string }[]> {
		const out = await this.packSources(ws, ctr, runId);
		await this.deps.db.update(remoteRun).set({ sourceSha: out.map((s) => `${s.repo}:${s.sha}`).join(",") }).where(eq(remoteRun.id, runId));
		return out;
	}

	/**
	 * The project's worktrees packed into the bucket under `id` (a run's, or a remote agent session's chat), each with a
	 * signed GET for the runner that unpacks them.
	 */
	async packSources(ws: WorkspaceRow, ctr: ContainerRow, id: string): Promise<{ repo: string; url: string; sha: string }[]> {
		const { links, storage } = this.deps;
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const repos = (await this.deps.containers.reposOf(ctr.id)).filter((r) => r.link.mode === "worktree" && !r.link.stats?.removed);
		const out: { repo: string; url: string; sha: string }[] = [];
		for (const { repo } of repos) {
			const key = keys.remote(ws.orgId, id, repo.slug);
			const put = await storage.sign(where, "PUT", key, 1800);
			if (!put) throw new RequestError(409, "storage_required", "Remote runs travel through a storage bucket: set one up in Settings → Storage.");
			const packed = await links.call(ws.runnerId!, "container.sourceArchive", { workspaceId: ws.id, slug: ctr.slug, repo: repo.slug, url: put, maxBytes: SOURCE_MAX_BYTES }, { timeoutMs: PACK_TIMEOUT_MS }).catch((err) => {
				if (err instanceof RequestError && err.code === "too_large") throw new RequestError(409, "source_too_large", `${repo.slug} is larger than ${SOURCE_MAX_BYTES / 1048576} MB packed; remote runs cannot carry it.`);
				throw err;
			});
			const get = await storage.sign(where, "GET", key, 3 * 3600);
			out.push({ repo: repo.slug, url: get!, sha: packed.sha });
		}
		return out;
	}

	async cancel(ctr: ContainerRow, runId: string, actor: RemoteActor): Promise<RemoteRunDto> {
		if (!canEditWorkspace(actor.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot cancel its runs.");
		const row = await this.runOf(ctr, runId);
		if (isRemoteRunDone(row.state as RemoteRunState)) return this.toDto(row);
		if (row.runnerId && this.deps.links.isOnline(row.runnerId)) await this.deps.links.call(row.runnerId, "remote.cancel", { runId }).catch(() => {});
		// The runner's own status event says cancelled too; this one is for a runner that went away meanwhile.
		const done = await this.finish(runId, { state: "cancelled", exitCode: null, error: null });
		return this.toDto(done ?? row);
	}

	async list(ctr: ContainerRow, limit = 30): Promise<RemoteRunDto[]> {
		const rows = await this.deps.db.select().from(remoteRun).where(eq(remoteRun.containerId, ctr.id)).orderBy(desc(remoteRun.createdAt)).limit(limit);
		return rows.map((r) => this.toDto(r));
	}

	/** A run and its log from line `since` on (the lines Yard still keeps of it). Without `runId`: the project's latest run. */
	async log(ctr: ContainerRow, runId: string | undefined, since = 0): Promise<RemoteRunLog> {
		const row = runId ? await this.runOf(ctr, runId) : (await this.deps.db.select().from(remoteRun).where(eq(remoteRun.containerId, ctr.id)).orderBy(desc(remoteRun.createdAt)).limit(1))[0];
		if (!row) throw new RequestError(404, "run_not_found", "This project has no remote runs yet.");
		return { run: this.toDto(row), ...linesFrom(row, since) };
	}

	private async runOf(ctr: ContainerRow, runId: string): Promise<RunRow> {
		const [row] = await this.deps.db.select().from(remoteRun).where(and(eq(remoteRun.id, runId), eq(remoteRun.containerId, ctr.id)));
		if (!row) throw new RequestError(404, "run_not_found", `This project has no remote run ${runId} (yard remote status lists the latest).`);
		return row;
	}

	// ── Events from the target runner ──────────────────────────────────────

	private async onLog(runnerId: string, runId: string, lines: RemoteLogLine[]): Promise<void> {
		const [row] = await this.deps.db.select().from(remoteRun).where(eq(remoteRun.id, runId));
		// Routed by the row: only the runner the run went to may write to it.
		if (!row || row.runnerId !== runnerId || isRemoteRunDone(row.state as RemoteRunState)) return;
		const text = lines.map((l) => (l.stream === "yard" ? `[yard] ${l.text}` : l.text));
		const log = capLog(row.log ? `${row.log}\n${text.join("\n")}` : text.join("\n"));
		await this.deps.db.update(remoteRun).set({ log, logLines: row.logLines + text.length }).where(eq(remoteRun.id, runId));
		this.deps.broker.publish(channels.container(row.containerId), "remote.run", { containerId: row.containerId, runId, lines: text });
	}

	private async onStatus(runnerId: string, p: RemoteRunStatus): Promise<void> {
		const [row] = await this.deps.db.select().from(remoteRun).where(eq(remoteRun.id, p.runId));
		if (!row || row.runnerId !== runnerId) return;
		if (!isRemoteRunDone(p.state)) {
			if (row.state === "queued") {
				const [next] = await this.deps.db.update(remoteRun).set({ state: "running" }).where(eq(remoteRun.id, row.id)).returning();
				if (next) this.publish(next);
			}
			return;
		}
		if (isRemoteRunDone(row.state as RemoteRunState)) return;
		// The output comes back before the run counts as ended, so whoever waits on it finds the files in place.
		let artifacts: { files: { path: string; size: number }[]; screenshots: string[] } | null = null;
		let error = p.error;
		if (this.capped.delete(row.id) && error?.startsWith("Stopped after")) error = `${OVER_RUN_MINUTES}: ${error}`;
		if (p.outputBytes) {
			artifacts = await this.fetchOutput(row).catch((err) => {
				error = `${error ? `${error}; ` : ""}its output could not be brought back: ${String(err instanceof Error ? err.message : err)}`;
				return null;
			});
		}
		await this.finish(row.id, { state: p.state, exitCode: p.exitCode, error, ...(artifacts ? { artifacts: artifacts.files, screenshots: artifacts.screenshots } : {}) });
	}

	/** Has the workspace's runner unpack a run's output into the project. Nothing is written unless it all checks out. */
	private async fetchOutput(row: RunRow): Promise<{ files: { path: string; size: number }[]; screenshots: string[] }> {
		const { db, links, storage } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = await db.select().from(container).where(eq(container.id, row.containerId));
		if (!ws?.runnerId || !ctr) throw new Error("the project is gone");
		if (!links.isOnline(ws.runnerId)) throw new Error("this workspace's computer is offline");
		const url = await storage.sign({ orgId: ws.orgId, workspaceId: ws.id }, "GET", keys.remoteOutput(ws.orgId, row.id), 1800);
		if (!url) throw new Error("no storage bucket");
		return links.call(ws.runnerId, "container.remoteArtifacts", { workspaceId: ws.id, slug: ctr.slug, runId: row.id, url, maxBytes: REMOTE_OUTPUT_MAX_BYTES }, { timeoutMs: PACK_TIMEOUT_MS });
	}

	/**
	 * Ends a run once (a later status for it changes nothing). A run that passed proves its runner for the need: the
	 * picker then says Confirmed, for as long as the runner still reports what the need takes.
	 */
	private async finish(runId: string, input: { state: RemoteRunState; exitCode: number | null; error: string | null; artifacts?: { path: string; size: number }[]; screenshots?: string[] }): Promise<RunRow | null> {
		const { db } = this.deps;
		const [row] = await db
			.update(remoteRun)
			.set({ state: input.state, exitCode: input.exitCode, error: input.error?.slice(0, 2000) ?? null, finishedAt: new Date(), ...(input.artifacts ? { artifacts: input.artifacts } : {}), ...(input.screenshots ? { screenshots: input.screenshots } : {}) })
			.where(and(eq(remoteRun.id, runId), inArray(remoteRun.state, ["queued", "running"])))
			.returning();
		const timer = this.watchdogs.get(runId);
		if (timer) clearTimeout(timer);
		this.watchdogs.delete(runId);
		if (!row) return null;
		if (row.state === "passed" && row.runnerId && row.needKey !== "run:any") {
			const now = new Date();
			await db.insert(runnerNeedCheck).values({ runnerId: row.runnerId, needKey: row.needKey, confirmedAt: now, remoteRunId: row.id }).onConflictDoUpdate({ target: [runnerNeedCheck.runnerId, runnerNeedCheck.needKey], set: { confirmedAt: now, remoteRunId: row.id } });
		}
		this.publish(row);
		// Run minutes (O26): once per run, whatever ends it.
		await meterRemoteRun(db, row);
		return row;
	}

	/** A runner that went away mid-run never says it ended: past its timeout and some grace, Yard says so itself. */
	private watch(runId: string, ms: number): void {
		const timer = setTimeout(() => {
			this.watchdogs.delete(runId);
			void this.serial(runId, () => this.finish(runId, { state: "error", exitCode: null, error: "The computer stopped answering before the run ended." }));
		}, ms);
		timer.unref?.();
		this.watchdogs.set(runId, timer);
	}

	private publish(row: RunRow): void {
		this.deps.broker.publish(channels.container(row.containerId), "remote.run", { containerId: row.containerId, run: this.toDto(row) });
		// The run index (W40): every state a remote run passes through.
		void reportRun(this.deps, { sourceTable: "remote_run", sourceId: row.id, kind: "remote", projectId: row.workspaceId, status: statusOf(row.state), containerId: row.containerId, title: row.probe ? "Probe" : row.command.slice(0, 200), startedBy: row.startedBy, location: "remote", startedAt: row.createdAt, ...(row.finishedAt ? { endedAt: row.finishedAt } : {}) });
	}

	toDto(row: RunRow): RemoteRunDto {
		return {
			id: row.id,
			containerId: row.containerId,
			runnerId: row.runnerId,
			runnerName: row.runnerName,
			needKey: row.needKey,
			command: row.command,
			state: row.state as RemoteRunState,
			exitCode: row.exitCode,
			error: row.error,
			probe: row.probe,
			artifacts: row.artifacts ?? [],
			screenshots: row.screenshots ?? [],
			startedBy: row.startedBy,
			createdAt: row.createdAt.toISOString(),
			finishedAt: row.finishedAt?.toISOString() ?? null,
		};
	}

	/** Who started a run, by name (for the list). */
	async names(ids: string[]): Promise<Map<string, string>> {
		if (!ids.length) return new Map();
		const rows = await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids));
		return new Map(rows.map((r) => [r.id, r.name]));
	}
}

const RANK = { confirmed: 0, reported: 1, "not-allowed": 2, missing: 3 } as const;
const rank = (r: RemoteRunner) => RANK[r.state];

/** The last lines of a log, at most `REMOTE_LOG_MAX_CHARS`, cut at a line. */
export function capLog(log: string): string {
	if (log.length <= REMOTE_LOG_MAX_CHARS) return log;
	const tail = log.slice(-REMOTE_LOG_MAX_CHARS);
	const cut = tail.indexOf("\n");
	return cut >= 0 ? tail.slice(cut + 1) : tail;
}

/** The lines of a run's kept log from line number `since` on; `total` is how many it produced in all. */
export function linesFrom(row: Pick<RunRow, "log" | "logLines">, since: number): { lines: string[]; total: number } {
	const kept = row.log ? row.log.split("\n") : [];
	const first = row.logLines - kept.length;
	return { lines: kept.slice(Math.max(0, since - first)), total: row.logLines };
}

;
