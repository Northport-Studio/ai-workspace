/**
 * Remote runs (docs/runner.md → Remote runs): a project says what it needs from a machine (`yard needs set`), a person
 * picks one of the org's runners that could meet it, and `yard remote run` runs commands there against the worktrees'
 * current state. The workspace, its files and the agent stay where they are.
 *
 * The API never runs anything itself. It packs the worktrees on the workspace's runner (`container.sourceArchive`)
 * into the org bucket, hands the target runner signed URLs (`remote.run`), follows the run by its events, and has the
 * workspace's runner unpack the output into the project (`container.remoteArtifacts`).
 *
 * Nothing reaches the other computer before its owner (or whoever allowed it in the workspace) says yes to a preview
 * of the run ("Asking first", remote-approval.ts): the run waits `queued` with `approval.state` waiting, packed into
 * the org's own bucket, until someone answers in the web app, the Inbox or the desktop app on that computer, or an
 * earlier "Always" answer covers it.
 *
 * Which runners are offered: the org's own, official ones, the viewer's personal runners, and any runner the workspace
 * already allows; never edge runners or the workspace's own runner. A runner takes runs from exactly the workspaces
 * that allow it (`workspace_runner`): in Workspace settings → Runners, or with Connect on a project's Needs card. Any
 * editor of the workspace may allow an org or official runner; a personal runner only its owner.
 */
import { canEditWorkspace, isRemoteRunDone, needKey, needLabel, newId, type Need, REMOTE_APPROVAL_MINUTES, REMOTE_OUTPUT_MAX_BYTES, REMOTE_PREVIEW_FILES, REMOTE_RUN_DEFAULT_MINUTES, REMOTE_RUNS_PER_PROJECT, type RemoteRunApproval, type RemoteRunChoice, type RemoteRunState, RequestError, runnerMeets, runnerMissingFix, runnerNeedState, runnerOs } from "@yard/shared";
import type { ProjectNeeds, RemoteRunDto, RemoteRunGrant, RemoteRunner, RemoteRunLog, WorkspaceRunners } from "@yard/shared/contract";
import { channels, type RemoteLogLine, type RemoteRunStatus, type RunnerCapabilities } from "@yard/shared/protocol";
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { container, remoteRun, remoteRunDecision, runner, runnerNeedCheck, user, workspace, workspaceRunner } from "../db/schema/index.ts";
import { approversOf, buildPreview, grantsFor, installPromptOffers, postPrompt, REMOTE_SESSION_DEFAULT_MINUTES, SESSION_NEED_KEY, settlePrompt, standingGrant, summaryOf } from "./remote-approval.ts";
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
	/** Prompts nobody has answered yet: each cancels its run at `expiresAt`. */
	private readonly expiries = new Map<string, ReturnType<typeof setTimeout>>();
	/** The startup query that re-arms waiting prompts; shutdown waits for it, so the database never closes under it. */
	private rearming: Promise<void> = Promise.resolve();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.on("remote.log", (runnerId, p) => void this.serial(p.runId, () => this.onLog(runnerId, p.runId, p.lines)));
		this.deps.links.on("remote.status", (runnerId, p) => void this.serial(p.runId, () => this.onStatus(runnerId, p)));
		// Answered in the desktop app on the target computer: only that runner may answer for it.
		this.deps.links.on("remote.decision", (runnerId, p) => void this.serial(p.runId, () => this.onDesktopDecision(runnerId, p.runId, p.choice)));
		installPromptOffers(this.deps);
		this.deps.links.onStatus(async (runnerId, online) => {
			if (!online) return;
			// Approved runs not sent yet, and runs sent whose end we never heard (either side restarted). Sending again is
			// safe: the runner journals each run id, so it replays what it already did instead of running it twice.
			const open = await this.deps.db.select().from(remoteRun).where(and(eq(remoteRun.runnerId, runnerId), inArray(remoteRun.state, ["queued", "running"]), ne(remoteRun.needKey, SESSION_NEED_KEY)));
			for (const row of open) if (row.state === "running" || row.approval?.state === "approved") {
				await this.serial(row.id, () => this.launch(row.id, { resend: true })).catch((error) => console.error(JSON.stringify({ tag: "remote_dispatch_recovery_failed", runId: row.id, error: String(error) })));
			}
		});
		// Prompts left waiting by an earlier process still end at their time.
		this.rearming = this.rearm().catch((err) => console.error(JSON.stringify({ tag: "remote_prompt_rearm_failed", error: String(err instanceof Error ? err.message : err) })));
	}

	/** Before the database closes: waits for the startup query and clears the prompt and time-limit timers. */
	async shutdown(): Promise<void> {
		await this.rearming;
		for (const timer of [...this.expiries.values(), ...this.watchdogs.values()]) clearTimeout(timer);
		this.expiries.clear();
		this.watchdogs.clear();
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
		// Its "Always" answers go with it: allowed again, it asks again.
		await db.update(remoteRunDecision).set({ revokedAt: new Date(), revokedBy: actor.userId }).where(and(eq(remoteRunDecision.workspaceId, ws.id), eq(remoteRunDecision.runnerId, runnerId), isNull(remoteRunDecision.revokedAt)));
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
	 * does not meet the need, too many runs at once, or no storage bucket. Then packs the worktrees and asks the
	 * computer's owner (the run comes back `queued` with `approval.state` waiting), unless an "Always" answer covers it.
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
		const running = await db.select({ id: remoteRun.id }).from(remoteRun).where(and(eq(remoteRun.containerId, ctr.id), inArray(remoteRun.state, ["queued", "running"]), ne(remoteRun.needKey, SESSION_NEED_KEY)));
		if (running.length >= REMOTE_RUNS_PER_PROJECT) throw new RequestError(409, "too_many_runs", `This project already has ${running.length} remote runs going; wait for one to end, or cancel it (yard remote cancel <run>).`);

		const runId = newId("rrn");
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const outputPut = await storage.sign(where, "PUT", keys.remoteOutput(ws.orgId, runId), 3 * 3600);
		if (!outputPut) throw new RequestError(409, "storage_required", "Remote runs travel through a storage bucket: set one up in Settings → Storage.");

		const limit = runLimit(ws.runs ?? null, input.timeoutMinutes, REMOTE_RUN_DEFAULT_MINUTES);
		if (limit.capped) this.capped.add(runId);
		const [row] = await db
			.insert(remoteRun)
			.values({ id: runId, workspaceId: ws.id, containerId: ctr.id, runnerId: target.id, runnerName: target.name, needKey: need ? needKey(need) : "run:any", command: probe ? "(probe)" : input.command, probe, startedBy: actor.userId, state: "queued" })
			.returning();
		this.publish(row!);

		let approval: RemoteRunApproval;
		try {
			const sources = probe ? [] : await this.packSources(ws, ctr, runId, REMOTE_PREVIEW_FILES);
			await db.update(remoteRun).set({ sourceSha: sources.map((s) => `${s.repo}:${s.sha}`).join(",") }).where(eq(remoteRun.id, runId));
			const [starter] = await db.select({ name: user.name }).from(user).where(eq(user.id, actor.userId));
			const preview = buildPreview({
				runId,
				computer: { id: target.id, name: target.name },
				project: { id: ctr.id, title: ctr.title },
				workspace: { id: ws.id, name: ws.name },
				requestedBy: { id: actor.userId, name: starter?.name ?? "Someone" },
				command: input.command,
				probe,
				sources,
				maxOutputBytes: REMOTE_OUTPUT_MAX_BYTES,
				timeoutMinutes: limit.minutes,
			});
			const approvers = await approversOf(this.deps, ws.id, target.id, actor.userId);
			const grant = await standingGrant(this.deps, ws.id, ctr.id, target.id);
			if (grant) {
				const by = grant.decidedBy ? ((await this.names([grant.decidedBy])).get(grant.decidedBy) ?? null) : null;
				approval = { state: "standing", choice: grant.choice, by, via: "standing", at: new Date().toISOString(), approvers, preview };
			} else approval = { state: "waiting", choice: null, by: null, via: null, at: null, approvers, preview };
			await db.update(remoteRun).set({ approval }).where(eq(remoteRun.id, runId));
		} catch (err) {
			throw await this.failStart(runId, err);
		}

		if (approval.state === "standing") {
			try {
				return this.toDto(await this.launch(runId));
			} catch (err) {
				throw await this.failStart(runId, err);
			}
		}
		await this.ask(runId, approval);
		const [waiting] = await db.select().from(remoteRun).where(eq(remoteRun.id, runId));
		this.publish(waiting!);
		return this.toDto(waiting!);
	}

	/**
	 * A live agent session on another computer (`yard agent call --computer`) asks that computer's owner first, with the
	 * same prompt and answers as a run: the agent, its model and task, the worktrees packed for it (under the session's
	 * chat id, which its first turn sends) and its time limit. `standing`: an "Always" answer covers it and it may start;
	 * `waiting`: `Delegation.sessionAnswered` starts it, or says it was refused, once someone answers or the prompt expires.
	 */
	async askSession(ws: WorkspaceRow, ctr: ContainerRow, input: { runner: { id: string; name: string }; chatId: string; agentId: string; agent: string; model: string | null; task: string; message: string }, actor: { userId: string }): Promise<{ runId: string; state: "waiting" | "standing"; packed: { repo: string; sha: string }[]; timeoutMinutes: number }> {
		const { db, links } = this.deps;
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so the project's files cannot be packed for the session.");
		const runId = newId("rrn");
		const limit = runLimit(ws.runs ?? null, undefined, REMOTE_SESSION_DEFAULT_MINUTES);
		await db.insert(remoteRun).values({ id: runId, workspaceId: ws.id, containerId: ctr.id, runnerId: input.runner.id, runnerName: input.runner.name, needKey: SESSION_NEED_KEY, command: input.message, probe: false, startedBy: actor.userId, state: "queued" });
		try {
			const sources = await this.packSources(ws, ctr, input.chatId, REMOTE_PREVIEW_FILES);
			const packed = sources.map((s) => ({ repo: s.repo, sha: s.sha }));
			const [starter] = await db.select({ name: user.name }).from(user).where(eq(user.id, actor.userId));
			const preview = buildPreview({
				runId,
				computer: input.runner,
				project: { id: ctr.id, title: ctr.title },
				workspace: { id: ws.id, name: ws.name },
				requestedBy: { id: actor.userId, name: starter?.name ?? "Someone" },
				command: "",
				probe: false,
				sources,
				maxOutputBytes: REMOTE_OUTPUT_MAX_BYTES,
				timeoutMinutes: limit.minutes,
				session: { chatId: input.chatId, agentId: input.agentId, agent: input.agent, model: input.model, task: input.task },
			});
			const approvers = await approversOf(this.deps, ws.id, input.runner.id, actor.userId);
			const grant = await standingGrant(this.deps, ws.id, ctr.id, input.runner.id);
			const sourceSha = packed.map((s) => `${s.repo}:${s.sha}`).join(",");
			if (grant) {
				const by = grant.decidedBy ? ((await this.names([grant.decidedBy])).get(grant.decidedBy) ?? null) : null;
				const approval: RemoteRunApproval = { state: "standing", choice: grant.choice, by, via: "standing", at: new Date().toISOString(), approvers, preview };
				await db.update(remoteRun).set({ approval, sourceSha, state: "passed", finishedAt: new Date() }).where(eq(remoteRun.id, runId));
				console.log(JSON.stringify({ tag: "remote_session_standing", runId, runner: input.runner.id, chatId: input.chatId, grant: grant.id }));
				return { runId, state: "standing", packed, timeoutMinutes: limit.minutes };
			}
			const approval: RemoteRunApproval = { state: "waiting", choice: null, by: null, via: null, at: null, approvers, preview };
			await db.update(remoteRun).set({ approval, sourceSha }).where(eq(remoteRun.id, runId));
			await this.ask(runId, approval);
			console.log(JSON.stringify({ tag: "remote_session_asked", runId, runner: input.runner.id, chatId: input.chatId }));
			return { runId, state: "waiting", packed, timeoutMinutes: limit.minutes };
		} catch (err) {
			const message = err instanceof RequestError ? err.message : String(err instanceof Error ? err.message : err);
			await db.update(remoteRun).set({ state: "error", error: message.slice(0, 2000), finishedAt: new Date() }).where(eq(remoteRun.id, runId));
			throw err;
		}
	}

	/** A session's prompt was answered or expired: its row ends, and the session starts or is told it may not. */
	private async settleSession(row: RunRow, outcome: "allowed" | "refused", why: string | null): Promise<RunRow> {
		const [done] = await this.deps.db
			.update(remoteRun)
			.set({ state: outcome === "allowed" ? "passed" : "cancelled", error: why?.slice(0, 2000) ?? null, finishedAt: new Date() })
			.where(and(eq(remoteRun.id, row.id), eq(remoteRun.state, "queued")))
			.returning();
		const chatId = row.approval?.preview.session?.chatId;
		if (done && chatId) await this.deps.delegation.sessionAnswered(chatId, row.id, outcome, why);
		return done ?? row;
	}

	/** Signed links to the worktrees a session's prompt showed, packed under its chat id: what its first turn unpacks. */
	async signedSources(ws: WorkspaceRow, id: string, packed: { repo: string; sha: string }[]): Promise<{ repo: string; url: string; sha: string }[]> {
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const out: { repo: string; url: string; sha: string }[] = [];
		for (const p of packed) {
			const url = await this.deps.storage.sign(where, "GET", keys.remote(ws.orgId, id, p.repo), 3 * 3600);
			if (!url) throw new RequestError(409, "storage_required", "Remote sessions travel through a storage bucket: set one up in Settings → Storage.");
			out.push({ repo: p.repo, url, sha: p.sha });
		}
		return out;
	}

	/** A run that could not start ends as an error with why; the caller gets the same refusal. */
	private async failStart(runId: string, err: unknown): Promise<unknown> {
		const message = err instanceof RequestError ? err.message : String(err instanceof Error ? err.message : err);
		await this.finish(runId, { state: "error", exitCode: null, error: message });
		return err instanceof RequestError ? new RequestError(err.status === 404 ? 409 : err.status, err.code, message) : err;
	}

	/**
	 * Sends an approved run to its computer: fresh signed URLs for what was packed and for its output, then `remote.run`
	 * with who allowed it (the runner says so in the run's log). Nothing is signed before this.
	 *
	 * The run is claimed (`queued` → `running`) before it is sent, so only one process ever sends it; a failed send
	 * gives the claim back. `resend` sends a claimed run again after a reconnect; the runner's journal dedupes it.
	 */
	private async launch(runId: string, { resend = false } = {}): Promise<RunRow> {
		const { db, links, storage } = this.deps;
		const [row] = await db.select().from(remoteRun).where(eq(remoteRun.id, runId));
		const sendable = row?.state === "queued" || (resend && row?.state === "running");
		if (!row || !sendable || !row.runnerId) throw new RequestError(409, "run_not_waiting", "This run is not waiting to start any more.");
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = await db.select().from(container).where(eq(container.id, row.containerId));
		if (!ws || !ctr) throw new RequestError(409, "project_gone", "The project of this run is gone.");
		if (!links.isOnline(row.runnerId)) throw new RequestError(409, "runner_offline", `${row.runnerName} went offline before the run could start.`);
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const outputUrl = await storage.sign(where, "PUT", keys.remoteOutput(ws.orgId, runId), 3 * 3600);
		if (!outputUrl) throw new RequestError(409, "storage_required", "Remote runs travel through a storage bucket: set one up in Settings → Storage.");
		const sources: { repo: string; url: string; sha: string }[] = [];
		for (const part of row.probe || !row.sourceSha ? [] : row.sourceSha.split(",")) {
			const at = part.lastIndexOf(":");
			const repo = part.slice(0, at);
			const url = await storage.sign(where, "GET", keys.remote(ws.orgId, runId, repo), 3 * 3600);
			sources.push({ repo, url: url!, sha: part.slice(at + 1) });
		}
		const a = row.approval;
		const timeoutMinutes = a?.preview.timeoutMinutes ?? REMOTE_RUN_DEFAULT_MINUTES;
		const allowed = a && a.choice && a.choice !== "deny" && a.via ? { approval: { by: a.by, choice: a.choice, via: a.via } } : {};
		let started: RunRow | undefined;
		if (row.state === "queued") {
			[started] = await db.update(remoteRun).set({ state: "running" }).where(and(eq(remoteRun.id, runId), eq(remoteRun.state, "queued"))).returning();
			if (!started) throw new RequestError(409, "run_not_waiting", "This run is not waiting to start any more.");
		}
		try {
			await links.call(
				row.runnerId,
				"remote.run",
				{ runId, need: ctr.needs ?? { desktop: false, why: "" }, command: row.probe ? "" : row.command, timeoutMs: timeoutMinutes * 60_000, sources, outputUrl, maxOutputBytes: REMOTE_OUTPUT_MAX_BYTES, probe: row.probe, ...allowed },
				{ timeoutMs: 60_000 },
			);
		} catch (err) {
			if (started) await db.update(remoteRun).set({ state: "queued" }).where(and(eq(remoteRun.id, runId), eq(remoteRun.state, "running")));
			throw err;
		}
		if (started) this.publish(started);
		clearTimeout(this.watchdogs.get(runId));
		this.watch(runId, timeoutMinutes * 60_000 + WATCHDOG_GRACE_MS);
		return started ?? row;
	}

	// ── The permission prompt ──────────────────────────────────────────────

	/** Shows the prompt: in each approver's Inbox, on the Machines page (by their user channel), and on the computer's desktop app. */
	private async ask(runId: string, approval: RemoteRunApproval): Promise<void> {
		const p = approval.preview;
		await postPrompt(this.deps, p, approval.approvers).catch((err) => console.error(JSON.stringify({ tag: "remote_prompt_inbox_failed", runId, error: String(err instanceof Error ? err.message : err) })));
		for (const u of approval.approvers) this.deps.broker.publish(channels.user(u), "remote.approval", { runId });
		// A runner from before 0.76 has no prompt of its own; the web app's still stands.
		await this.deps.links.call(p.computer.id, "remote.ask", { preview: p }, { timeoutMs: 15_000 }).catch(() => ({ shown: false }));
		this.expireAt(runId, p.expiresAt);
	}

	private expireAt(runId: string, at: string): void {
		const old = this.expiries.get(runId);
		if (old) clearTimeout(old);
		const timer = setTimeout(() => {
			this.expiries.delete(runId);
			void this.serial(runId, () => this.expire(runId));
		}, Math.max(0, new Date(at).getTime() - Date.now()));
		timer.unref?.();
		this.expiries.set(runId, timer);
	}

	private async expire(runId: string): Promise<void> {
		const [row] = await this.deps.db.select().from(remoteRun).where(eq(remoteRun.id, runId));
		if (!row || row.state !== "queued" || row.approval?.state !== "waiting") return;
		const [expired] = await this.deps.db.update(remoteRun).set({ approval: { ...row.approval, state: "expired", at: new Date().toISOString() } }).where(and(eq(remoteRun.id, runId), eq(remoteRun.state, "queued"), sql`${remoteRun.approval}->>'state' = 'waiting'`)).returning({ id: remoteRun.id });
		if (!expired) return;
		if (row.needKey === SESSION_NEED_KEY) {
			this.clearPrompt(row);
			await this.settleSession(row, "refused", `Nobody answered the permission prompt on ${row.runnerName} within ${REMOTE_APPROVAL_MINUTES} minutes.`);
			return;
		}
		await this.finish(runId, { state: "cancelled", exitCode: null, error: `Nobody answered the permission prompt on ${row.runnerName} within ${REMOTE_APPROVAL_MINUTES} minutes.` });
	}

	private async rearm(): Promise<void> {
		if (!this.deps.db) return; // codegen builds the app without a database
		const rows = await this.deps.db.select({ id: remoteRun.id, approval: remoteRun.approval }).from(remoteRun).where(eq(remoteRun.state, "queued"));
		for (const r of rows) if (r.approval?.state === "waiting") this.expireAt(r.id, r.approval.preview.expiresAt);
	}

	/**
	 * Answers a run's prompt. Only an approver may (the computer's owner, whoever allowed it in the workspace); the
	 * desktop app on that computer answers as its owner. Each answer is recorded; Deny cancels the run, the others
	 * send it, and the two "Always" answers stand for later runs until revoked.
	 */
	async decide(runId: string, choice: RemoteRunChoice, who: { userId: string | null; via: "web" | "inbox" | "desktop" }): Promise<RemoteRunDto> {
		const { db } = this.deps;
		const [row] = await db.select().from(remoteRun).where(eq(remoteRun.id, runId));
		const a = row?.approval;
		if (!row || !a || (who.via !== "desktop" && (!who.userId || !a.approvers.includes(who.userId)))) throw new RequestError(404, "run_not_found", "There is no remote run waiting for your answer with that id.");
		if (row.state !== "queued" || a.state !== "waiting") throw new RequestError(409, "already_decided", "This run has already been answered or ended.");
		if (new Date(a.preview.expiresAt).getTime() <= Date.now()) {
			await this.expire(runId);
			throw new RequestError(409, "already_decided", "The permission prompt expired.");
		}
		const by = who.userId ? ((await this.names([who.userId])).get(who.userId) ?? null) : null;
		const next: RemoteRunApproval = { ...a, state: choice === "deny" ? "denied" : "approved", choice, by, via: who.via, at: new Date().toISOString() };
		await db.transaction(async (tx) => {
			const [claimed] = await tx.update(remoteRun).set({ approval: next }).where(and(eq(remoteRun.id, runId), eq(remoteRun.state, "queued"), sql`${remoteRun.approval}->>'state' = 'waiting'`)).returning({ id: remoteRun.id });
			if (!claimed) throw new RequestError(409, "already_decided", "This run was already answered or ended.");
			await tx.insert(remoteRunDecision).values({ workspaceId: row.workspaceId, containerId: row.containerId, runnerId: row.runnerId, runnerName: row.runnerName, remoteRunId: row.id, choice, via: who.via, decidedBy: who.userId, summary: summaryOf(a.preview) });
		});
		console.log(JSON.stringify({ tag: "remote_run_decided", runId, runner: row.runnerId, choice, via: who.via }));
		this.clearPrompt(row);
		if (row.needKey === SESSION_NEED_KEY) return this.toDto(await this.settleSession(row, choice === "deny" ? "refused" : "allowed", choice === "deny" ? `Denied${by ? ` by ${by}` : ""} on the permission prompt.` : null));
		if (choice === "deny") {
			const done = await this.finish(runId, { state: "cancelled", exitCode: null, error: `Denied${by ? ` by ${by}` : ""} on the permission prompt.` });
			return this.toDto(done ?? row);
		}
		try {
			return this.toDto(await this.launch(runId));
		} catch (err) {
			const message = err instanceof RequestError ? err.message : String(err instanceof Error ? err.message : err);
			const done = await this.finish(runId, { state: "error", exitCode: null, error: message });
			return this.toDto(done ?? row);
		}
	}

	private async onDesktopDecision(runnerId: string, runId: string, choice: RemoteRunChoice): Promise<void> {
		const [row] = await this.deps.db.select({ runnerId: remoteRun.runnerId }).from(remoteRun).where(eq(remoteRun.id, runId));
		if (!row || row.runnerId !== runnerId) return;
		const [r] = await this.deps.db.select({ ownerId: runner.ownerId }).from(runner).where(eq(runner.id, runnerId));
		await this.decide(runId, choice, { userId: r?.ownerId ?? null, via: "desktop" }).catch((err) => {
			if (!(err instanceof RequestError)) throw err;
		});
	}

	/** The prompt is answered or its run ended: it goes from the Inbox, the Machines page and the desktop app. */
	private clearPrompt(row: Pick<RunRow, "id" | "runnerId" | "approval">): void {
		const timer = this.expiries.get(row.id);
		if (timer) clearTimeout(timer);
		this.expiries.delete(row.id);
		void settlePrompt(this.deps, row.id);
		for (const u of row.approval?.approvers ?? []) this.deps.broker.publish(channels.user(u), "remote.approval", { runId: row.id });
		if (row.runnerId && this.deps.links.isOnline(row.runnerId)) void this.deps.links.call(row.runnerId, "remote.settled", { runId: row.id }, { timeoutMs: 15_000 }).catch(() => {});
	}

	/** The runs of an org waiting for this person's answer, newest first. */
	async pendingFor(orgId: string, userId: string): Promise<RemoteRunDto[]> {
		const rows = await this.deps.db
			.select({ r: remoteRun })
			.from(remoteRun)
			.innerJoin(workspace, eq(workspace.id, remoteRun.workspaceId))
			.where(and(eq(workspace.orgId, orgId), eq(remoteRun.state, "queued")))
			.orderBy(desc(remoteRun.createdAt));
		return rows.filter(({ r }) => r.approval?.state === "waiting" && r.approval.approvers.includes(userId)).map(({ r }) => this.toDto(r));
	}

	/** Whether a run belongs to one of the org's workspaces. */
	async inOrg(orgId: string, runId: string): Promise<boolean> {
		const [row] = await this.deps.db.select({ id: remoteRun.id }).from(remoteRun).innerJoin(workspace, eq(workspace.id, remoteRun.workspaceId)).where(and(eq(remoteRun.id, runId), eq(workspace.orgId, orgId)));
		return !!row;
	}

	/** The "Always" answers this person may see and revoke in an org. */
	grants(orgId: string, userId: string): Promise<RemoteRunGrant[]> {
		return grantsFor(this.deps, orgId, userId);
	}

	/** Takes an "Always" answer back: later runs it covered ask again. */
	async revokeGrant(orgId: string, grantId: string, userId: string): Promise<void> {
		const mine = (await this.grants(orgId, userId)).find((g) => g.id === grantId);
		if (!mine) throw new RequestError(404, "grant_not_found", "There is no such standing answer you can take back.");
		await this.deps.db.update(remoteRunDecision).set({ revokedAt: new Date(), revokedBy: userId }).where(and(eq(remoteRunDecision.id, grantId), isNull(remoteRunDecision.revokedAt)));
		console.log(JSON.stringify({ tag: "remote_run_grant_revoked", grant: grantId, choice: mine.choice }));
	}

	/**
	 * The project's worktrees packed into the bucket under `id` (a run's, or a remote agent session's chat), each with a
	 * signed GET for the runner that unpacks them. With `list`, what each holds too (count, bytes, the first `list` files).
	 */
	async packSources(ws: WorkspaceRow, ctr: ContainerRow, id: string, list?: number): Promise<{ repo: string; url: string; sha: string; size: number; fileCount?: number; fileBytes?: number; files?: { path: string; size: number }[] }[]> {
		const { links, storage } = this.deps;
		const where = { orgId: ws.orgId, workspaceId: ws.id };
		const repos = (await this.deps.containers.reposOf(ctr.id)).filter((r) => r.link.mode === "worktree" && !r.link.stats?.removed);
		const out: Awaited<ReturnType<RemoteRuns["packSources"]>> = [];
		for (const { repo } of repos) {
			const key = keys.remote(ws.orgId, id, repo.slug);
			const put = await storage.sign(where, "PUT", key, 1800);
			if (!put) throw new RequestError(409, "storage_required", "Remote runs travel through a storage bucket: set one up in Settings → Storage.");
			const packed = await links.call(ws.runnerId!, "container.sourceArchive", { workspaceId: ws.id, slug: ctr.slug, repo: repo.slug, url: put, maxBytes: SOURCE_MAX_BYTES, ...(list ? { list } : {}) }, { timeoutMs: PACK_TIMEOUT_MS }).catch((err) => {
				if (err instanceof RequestError && err.code === "too_large") throw new RequestError(409, "source_too_large", `${repo.slug} is larger than ${SOURCE_MAX_BYTES / 1048576} MB packed; remote runs cannot carry it.`);
				throw err;
			});
			const get = await storage.sign(where, "GET", key, 3 * 3600);
			out.push({ repo: repo.slug, url: get!, sha: packed.sha, size: packed.size ?? 0, ...(packed.fileCount !== undefined ? { fileCount: packed.fileCount, fileBytes: packed.fileBytes, files: packed.files } : {}) });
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
		const rows = await this.deps.db.select().from(remoteRun).where(and(eq(remoteRun.containerId, ctr.id), ne(remoteRun.needKey, SESSION_NEED_KEY))).orderBy(desc(remoteRun.createdAt)).limit(limit);
		return rows.map((r) => this.toDto(r));
	}

	/** A run and its log from line `since` on (the lines Yard still keeps of it). Without `runId`: the project's latest run. */
	async log(ctr: ContainerRow, runId: string | undefined, since = 0): Promise<RemoteRunLog> {
		const row = runId ? await this.runOf(ctr, runId) : (await this.deps.db.select().from(remoteRun).where(and(eq(remoteRun.containerId, ctr.id), ne(remoteRun.needKey, SESSION_NEED_KEY))).orderBy(desc(remoteRun.createdAt)).limit(1))[0];
		if (!row) throw new RequestError(404, "run_not_found", "This project has no remote runs yet.");
		return { run: this.toDto(row), ...linesFrom(row, since) };
	}

	private async runOf(ctr: ContainerRow, runId: string): Promise<RunRow> {
		const [row] = await this.deps.db.select().from(remoteRun).where(and(eq(remoteRun.id, runId), eq(remoteRun.containerId, ctr.id), ne(remoteRun.needKey, SESSION_NEED_KEY)));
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
		// Cancelled, or failed, while its prompt was still up: the prompt goes, and says it is over.
		if (row.approval?.state === "waiting") {
			const approval: RemoteRunApproval = { ...row.approval, state: "expired", at: new Date().toISOString() };
			await db.update(remoteRun).set({ approval }).where(eq(remoteRun.id, runId));
			row.approval = approval;
			this.clearPrompt(row);
		}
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
			approval: row.approval ?? null,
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
