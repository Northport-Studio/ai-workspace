import { cronHref, newId, randomToken, RequestError } from "@yard/shared";
import type { CreateCronMonitorBody, CronExecution, CronMonitor, CronPing, CronPingKind, MonitorAlertEvent, MonitorSource } from "@yard/shared/contract";
import { DEFAULT_ALERT_SETTINGS } from "@yard/shared/contract";
import { nextFireAt, scheduleProblem } from "@yard/monitors";
import { and, asc, desc, eq, inArray, isNotNull, lt, ne, notInArray, sql } from "drizzle-orm";
import { cronExecution, cronMonitor, cronPing, workspace } from "../../db/schema/index.ts";
import { type AlertState, EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import type { AppDeps } from "../../deps.ts";
import { entityChanged } from "../entities/systems.ts";
import type { MonitorAlerts } from "./alerts.ts";
import type { DraftPlace } from "./environments.ts";
import type { MonitorSources } from "./sources.ts";

/**
 * Cron monitors (docs/monitors.md → Cron monitors), ported from Internalize's
 * cron-monitor module. A job pings `/v1/ping/<token>` (`/start`, `/fail`);
 * pings pair into executions; a checker under `cluster.leader("cron-monitors")`
 * marks monitors late (no ping by the next expected time plus grace) and
 * executions stuck (running past `maxRuntimeSeconds`).
 */

export type CronRow = typeof cronMonitor.$inferSelect;
type ExecutionRow = typeof cronExecution.$inferSelect;

/** How often the checker looks. */
export const CHECKER_INTERVAL_MS = 30_000;
const RECENT_EXECUTIONS = 30;
/** Slow-run detection: a baseline of at least this many successful runs, and a run at least this long (ported from anomaly.ts). */
export const ANOMALY_MIN_SAMPLES = 20;
export const ANOMALY_MIN_DURATION_MS = 5_000;
const ANOMALY_MULTIPLIER = 2;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

/** A run is slow when it takes more than twice the p95 of the recent successful ones; thin or fast data never is. */
export function isSlowRun(recentDurationsMs: number[], candidateMs: number): boolean {
	if (recentDurationsMs.length < ANOMALY_MIN_SAMPLES || candidateMs < ANOMALY_MIN_DURATION_MS) return false;
	const sorted = [...recentDurationsMs].sort((a, b) => a - b);
	const p95 = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))]!;
	return candidateMs > p95 * ANOMALY_MULTIPLIER;
}

/**
 * Pairing, ported from pairing.ts: each terminal ping (success or fail) closes the oldest execution still running
 * (FIFO), so `start A, start B, success, success` pairs A with the first success. A terminal with nothing open is an
 * execution of its own, its duration the one the job sent. Pure: given the open executions oldest first.
 */
export function pairTerminal(
	open: Pick<ExecutionRow, "id" | "startedAt">[],
	ping: { kind: Exclude<CronPingKind, "start">; at: Date; durationMs: number | null },
): { closes: string | null; startedAt: Date; durationMs: number | null } {
	const start = open[0];
	if (!start?.startedAt) return { closes: null, startedAt: ping.durationMs !== null ? new Date(ping.at.getTime() - ping.durationMs) : ping.at, durationMs: ping.durationMs };
	// Clock skew between API processes can put the terminal before its start: clamp to 0.
	return { closes: start.id, startedAt: start.startedAt, durationMs: ping.durationMs ?? Math.max(0, ping.at.getTime() - start.startedAt.getTime()) };
}

export function pingUrl(apiUrl: string, token: string): string {
	return `${apiUrl}/v1/ping/${token}`;
}

export class CronMonitors {
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(
		private readonly deps: AppDeps,
		private readonly alerts: MonitorAlerts,
		private readonly sources: MonitorSources,
	) {}

	executionDto(row: ExecutionRow): CronExecution {
		return { id: row.id, status: row.status, startedAt: iso(row.startedAt), finishedAt: iso(row.finishedAt), durationMs: row.durationMs, slow: row.slow };
	}

	/** A draft has no ping URL to show, to anyone. `recent` is oldest first: the last finished one gives "Last ran …, 2 min". */
	dto(row: CronRow, recent: ExecutionRow[], canEdit: boolean, sources: MonitorSource[] = []): CronMonitor {
		const lastFinished = recent.findLast((e) => e.finishedAt !== null);
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			name: row.name,
			pingToken: canEdit && row.liveAt ? row.pingToken : null,
			pingUrl: canEdit && row.liveAt ? pingUrl(this.deps.env.PUBLIC_API_URL, row.pingToken) : null,
			schedule: row.schedule,
			timezone: row.timezone,
			graceSeconds: row.graceSeconds,
			maxRuntimeSeconds: row.maxRuntimeSeconds,
			active: row.active,
			status: row.active ? row.status : "paused",
			alerts: row.alerts,
			lastPingAt: iso(row.lastPingAt),
			lastDurationMs: lastFinished?.durationMs ?? null,
			nextExpectedAt: iso(row.nextExpectedAt),
			recent: recent.map((e) => this.executionDto(e)),
			liveAt: iso(row.liveAt),
			containerId: row.containerId,
			docId: row.docId,
			// A cron monitor needs nothing from a person but its ping URL, which it gets when it is turned on.
			missing: [],
			ready: true,
			sources,
			changedCount: sources.filter((source) => source.changed).length,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	async get(id: string): Promise<CronRow | null> {
		const [row] = await this.deps.db.select().from(cronMonitor).where(eq(cronMonitor.id, id));
		return row ?? null;
	}

	private async recentFor(ids: string[]): Promise<Map<string, ExecutionRow[]>> {
		const out = new Map<string, ExecutionRow[]>();
		if (!ids.length) return out;
		const rows = await this.deps.db
			.select()
			.from(cronExecution)
			.where(and(inArray(cronExecution.monitorId, ids), sql`${cronExecution.id} in (select id from (select id, row_number() over (partition by monitor_id order by created_at desc) as n from cron_execution where monitor_id in ${ids}) r where r.n <= ${RECENT_EXECUTIONS})`))
			.orderBy(asc(cronExecution.createdAt));
		for (const r of rows) out.set(r.monitorId, [...(out.get(r.monitorId) ?? []), r]);
		return out;
	}

	async list(workspaceId: string, canEdit: boolean): Promise<CronMonitor[]> {
		const rows = await this.deps.db.select().from(cronMonitor).where(eq(cronMonitor.workspaceId, workspaceId)).orderBy(asc(cronMonitor.name));
		const recent = await this.recentFor(rows.map((r) => r.id));
		const sources = await this.sources.forMonitors("cron", rows.map((r) => r.id));
		return rows.map((r) => this.dto(r, recent.get(r.id) ?? [], canEdit, sources.get(r.id) ?? []));
	}

	async detail(row: CronRow, canEdit: boolean): Promise<CronMonitor> {
		return this.dto(row, (await this.recentFor([row.id])).get(row.id) ?? [], canEdit, await this.sources.list({ kind: "cron", id: row.id }));
	}

	private checkSchedule(schedule: string, timezone: string): void {
		// Cron jobs may run every minute: the 30 s floor is for flows the runner starts, not for pings.
		const problem = scheduleProblem(schedule, timezone, 60);
		if (problem) throw new RequestError(400, "invalid_schedule", problem);
	}

	/** `draft`: made as a draft (no ping URL, nothing expected) in a project or in a document of the workspace. Without it the monitor is live at once. */
	async create(ws: { id: string; orgId: string }, body: CreateCronMonitorBody, userId: string, draft?: DraftPlace): Promise<CronRow> {
		const timezone = body.timezone ?? "UTC";
		this.checkSchedule(body.schedule, timezone);
		const [row] = await this.deps.db
			.insert(cronMonitor)
			.values({
				id: newId("cmon"),
				orgId: ws.orgId,
				workspaceId: ws.id,
				name: body.name,
				pingToken: randomToken(24),
				schedule: body.schedule,
				timezone,
				graceSeconds: body.graceSeconds ?? 300,
				maxRuntimeSeconds: body.maxRuntimeSeconds ?? null,
				active: draft ? false : (body.active ?? true),
				nextExpectedAt: draft ? null : nextFireAt(body.schedule, { timezone }),
				alerts: { ...DEFAULT_ALERT_SETTINGS, ...(body.alerts ?? {}) },
				alertState: EMPTY_ALERT_STATE,
				liveAt: draft ? null : new Date(),
				containerId: draft?.containerId ?? null,
				docId: draft?.docId ?? null,
				createdBy: userId,
			})
			.returning();
		await this.changed(row!, "entity.created");
		return row!;
	}

	async update(row: CronRow, body: { name?: string; schedule?: string; timezone?: string; graceSeconds?: number; maxRuntimeSeconds?: number | null; active?: boolean; alerts?: Partial<CronRow["alerts"]>; rotatePingToken?: true }): Promise<CronRow> {
		const schedule = body.schedule ?? row.schedule;
		const timezone = body.timezone ?? row.timezone;
		if (body.schedule || body.timezone) this.checkSchedule(schedule, timezone);
		const rescheduled = schedule !== row.schedule || timezone !== row.timezone;
		const [updated] = await this.deps.db
			.update(cronMonitor)
			.set({
				name: body.name ?? row.name,
				schedule,
				timezone,
				graceSeconds: body.graceSeconds ?? row.graceSeconds,
				maxRuntimeSeconds: body.maxRuntimeSeconds === undefined ? row.maxRuntimeSeconds : body.maxRuntimeSeconds,
				// A draft is switched on by "Turn on", never by a patch.
				active: row.liveAt ? (body.active ?? row.active) : false,
				alerts: body.alerts ? { ...row.alerts, ...body.alerts } : row.alerts,
				...(rescheduled && row.liveAt ? { nextExpectedAt: nextFireAt(schedule, { from: row.lastPingAt ?? new Date(), timezone }) } : {}),
				...(body.rotatePingToken ? { pingToken: randomToken(24) } : {}),
				updatedAt: new Date(),
			})
			.where(eq(cronMonitor.id, row.id))
			.returning();
		await this.changed(updated!, "component.set");
		return updated!;
	}

	async remove(row: CronRow): Promise<void> {
		await this.deps.db.delete(cronMonitor).where(eq(cronMonitor.id, row.id));
		await this.sources.removeFor({ kind: "cron", id: row.id });
		await this.changed(row, "entity.deleted");
	}

	/**
	 * Turns a draft on: from now it has a ping URL and expects its job on schedule. `place` moves it out of its
	 * project (the workspace merge) and says which document its block is in. A live one is returned as it is.
	 */
	async turnOn(row: CronRow, place?: { docId: string | null }): Promise<CronRow> {
		if (row.liveAt) return row;
		const now = new Date();
		const [updated] = await this.deps.db
			.update(cronMonitor)
			.set({ liveAt: now, active: true, status: "new", nextExpectedAt: nextFireAt(row.schedule, { from: now, timezone: row.timezone }), alertState: EMPTY_ALERT_STATE, ...(place ? { containerId: null, docId: place.docId } : {}), updatedAt: now })
			.where(eq(cronMonitor.id, row.id))
			.returning();
		await this.changed(updated!, "component.set");
		return updated!;
	}

	/** Open tabs hear it; its entity (`monitor:cmon_…`) is found by search as it now is. */
	private async changed(row: CronRow, event: "entity.created" | "component.set" | "entity.deleted"): Promise<void> {
		this.deps.broker.publish(`ws:${row.workspaceId}`, "monitor.changed", { workspaceId: row.workspaceId, kind: "cron", id: row.id });
		await entityChanged(this.deps, { workspaceId: row.workspaceId, id: `monitor:${row.id}`, event });
	}

	/** Its status moved (a ping, late, stuck): the entity's `Status` changed, so Everything and ⌘K show it as it is. */
	private async statusChanged(row: CronRow): Promise<void> {
		await entityChanged(this.deps, { workspaceId: row.workspaceId, id: `monitor:${row.id}`, event: "component.set", component: "Status" }).catch(() => {});
	}

	async pings(monitorId: string, limit = 100): Promise<CronPing[]> {
		const rows = await this.deps.db.select().from(cronPing).where(eq(cronPing.monitorId, monitorId)).orderBy(desc(cronPing.receivedAt)).limit(limit);
		return rows.map((p) => ({ id: p.id, kind: p.kind, durationMs: p.durationMs, payload: p.payload, sourceIp: p.sourceIp, receivedAt: p.receivedAt.toISOString() }));
	}

	async executions(monitorId: string, limit = 100): Promise<CronExecution[]> {
		const rows = await this.deps.db.select().from(cronExecution).where(eq(cronExecution.monitorId, monitorId)).orderBy(desc(cronExecution.createdAt)).limit(limit);
		return rows.map((e) => this.executionDto(e));
	}

	/**
	 * A ping from the job. `start` opens an execution; `success` and `fail` close the oldest open one (or stand alone),
	 * move the next expected time on and settle the monitor's status, with an alert when that changes something.
	 */
	async recordPing(token: string, input: { kind: CronPingKind; durationMs?: number; payload?: string; sourceIp: string | null; now?: Date }): Promise<{ monitorId: string; executionId: string } | null> {
		const { db } = this.deps;
		const now = input.now ?? new Date();
		const [row] = await db.select().from(cronMonitor).where(eq(cronMonitor.pingToken, token));
		// A draft has no ping URL: its token answers like one that does not exist.
		if (!row?.liveAt) return null;
		const result = await db.transaction(async (tx) => {
			if (input.kind === "start") {
				const [exec] = await tx.insert(cronExecution).values({ id: newId("cex"), monitorId: row.id, status: "running", startedAt: now }).returning();
				await tx.insert(cronPing).values({ id: newId("cpg"), monitorId: row.id, kind: "start", payload: input.payload ?? null, sourceIp: input.sourceIp, executionId: exec!.id, receivedAt: now });
				return { executionId: exec!.id, closed: null as ExecutionRow | null };
			}
			const open = await tx.select().from(cronExecution).where(and(eq(cronExecution.monitorId, row.id), eq(cronExecution.status, "running"))).orderBy(asc(cronExecution.startedAt)).limit(1).for("update");
			const paired = pairTerminal(open, { kind: input.kind, at: now, durationMs: input.durationMs ?? null });
			const status = input.kind === "success" ? "succeeded" : "failed";
			const history = await tx
				.select({ d: cronExecution.durationMs })
				.from(cronExecution)
				.where(and(eq(cronExecution.monitorId, row.id), eq(cronExecution.status, "succeeded"), isNotNull(cronExecution.durationMs)))
				.orderBy(desc(cronExecution.createdAt))
				.limit(50);
			const slow = status === "succeeded" && paired.durationMs !== null && isSlowRun(history.map((h) => h.d!), paired.durationMs);
			const [exec] = paired.closes
				? await tx.update(cronExecution).set({ status, finishedAt: now, durationMs: paired.durationMs, slow }).where(eq(cronExecution.id, paired.closes)).returning()
				: await tx.insert(cronExecution).values({ id: newId("cex"), monitorId: row.id, status, startedAt: paired.startedAt, finishedAt: now, durationMs: paired.durationMs, slow }).returning();
			await tx.insert(cronPing).values({ id: newId("cpg"), monitorId: row.id, kind: input.kind, durationMs: paired.durationMs, payload: input.payload ?? null, sourceIp: input.sourceIp, executionId: exec!.id, receivedAt: now });
			await tx
				.update(cronMonitor)
				.set({ lastPingAt: now, status: input.kind === "success" ? "healthy" : "failed", nextExpectedAt: nextFireAt(row.schedule, { from: now, timezone: row.timezone }), updatedAt: now })
				.where(eq(cronMonitor.id, row.id));
			return { executionId: exec!.id, closed: exec! };
		});
		if (result.closed) {
			const event: MonitorAlertEvent | "recovered" | null = input.kind === "fail" ? "failed" : result.closed.slow ? "slow" : "recovered";
			await this.alert(row, event, now, result.closed);
		}
		this.deps.broker.publish(`ws:${row.workspaceId}`, "monitor.run", { type: "monitor.cron.changed", cronId: row.id, status: input.kind === "start" ? row.status : input.kind === "success" ? "healthy" : "failed" });
		if (input.kind !== "start") await this.statusChanged(row);
		return { monitorId: row.id, executionId: result.executionId };
	}

	/**
	 * The cron alert rules (ported from cron-monitor/alerts.ts): late, failed and stuck alert at once and share one
	 * cooldown; a success after one of them alerts recovery once; a slow run alerts unless something worse is open.
	 */
	private async alert(row: CronRow, event: MonitorAlertEvent | "recovered", now: Date, exec?: ExecutionRow): Promise<void> {
		const { db } = this.deps;
		const [fresh] = await db.select({ alertState: cronMonitor.alertState, alerts: cronMonitor.alerts, name: cronMonitor.name, schedule: cronMonitor.schedule }).from(cronMonitor).where(eq(cronMonitor.id, row.id));
		if (!fresh || !fresh.alerts.enabled) return;
		const state: AlertState = fresh.alertState;
		const cooling = state.lastAlertAt !== null && now.getTime() - new Date(state.lastAlertAt).getTime() < fresh.alerts.cooldownMinutes * 60_000;
		let next: AlertState = state;
		let send: MonitorAlertEvent | null = null;
		if (event === "recovered") {
			if (state.alerting && fresh.alerts.notifyRecovery) send = "recovered";
			next = { failStreak: 0, alerting: false, lastAlertAt: state.lastAlertAt };
		} else if (event === "slow") {
			next = { ...state, failStreak: 0 };
			if (!state.alerting && !cooling) {
				send = "slow";
				next = { ...next, lastAlertAt: now.toISOString() };
			}
		} else {
			next = { ...state, failStreak: state.failStreak + 1 };
			if (!(state.alerting && cooling)) {
				send = event;
				next = { failStreak: next.failStreak, alerting: true, lastAlertAt: now.toISOString() };
			}
		}
		await db.update(cronMonitor).set({ alertState: next }).where(eq(cronMonitor.id, row.id));
		if (!send) return;
		const [ws] = await db.select({ slug: workspace.slug, orgSlug: sql<string>`(select slug from org where org.id = ${workspace.orgId})` }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const href = ws ? cronHref(ws.orgSlug, ws.slug, row.id) : "/";
		const seconds = (ms: number | null | undefined) => (ms == null ? "" : ms < 1000 ? `${ms} ms` : `${Math.round(ms / 100) / 10} s`);
		const copy: Record<MonitorAlertEvent, { title: string; message: string }> = {
			late: { title: `${fresh.name} is late`, message: `No ping arrived by its schedule (${fresh.schedule}) plus ${row.graceSeconds} s of grace.` },
			failed: { title: `${fresh.name} failed`, message: "The job reported a failure (a ping to /fail)." },
			stuck: { title: `${fresh.name} is stuck`, message: `A run started and has not finished within ${row.maxRuntimeSeconds} s.` },
			slow: { title: `${fresh.name} ran slow`, message: `This run took ${seconds(exec?.durationMs)}, more than twice the usual.` },
			recovered: { title: `${fresh.name} recovered`, message: "The job pinged successfully again." },
			failing: { title: "", message: "" },
			runner_offline: { title: "", message: "" },
			runner_online: { title: "", message: "" },
		};
		await this.alerts.send({ orgId: row.orgId, workspaceId: row.workspaceId, monitorKind: "cron", monitorId: row.id, monitorName: fresh.name, event: send, title: copy[send].title, message: copy[send].message, href });
	}

	/** Marks late monitors and stuck runs. Idempotent: a late monitor is not late again until it pinged. */
	async check(now = new Date()): Promise<{ late: number; stuck: number }> {
		const { db } = this.deps;
		let late = 0;
		let stuck = 0;
		// A monitor that never pinged waits for its first ping before it can be late (as in Internalize).
		const due = await db
			.select()
			.from(cronMonitor)
			.where(and(eq(cronMonitor.active, true), isNotNull(cronMonitor.liveAt), isNotNull(cronMonitor.lastPingAt), isNotNull(cronMonitor.nextExpectedAt), notInArray(cronMonitor.status, ["late", "stuck"]), lt(cronMonitor.nextExpectedAt, new Date(now.getTime()))));
		for (const row of due) {
			if (row.nextExpectedAt!.getTime() + row.graceSeconds * 1000 >= now.getTime()) continue;
			const [marked] = await db
				.update(cronMonitor)
				.set({ status: "late", updatedAt: now })
				.where(and(eq(cronMonitor.id, row.id), ne(cronMonitor.status, "late")))
				.returning();
			if (!marked) continue;
			late++;
			await this.alert(row, "late", now);
			this.deps.broker.publish(`ws:${row.workspaceId}`, "monitor.run", { type: "monitor.cron.changed", cronId: row.id, status: "late" });
			await this.statusChanged(row);
		}
		const running = await db
			.select({ exec: cronExecution, monitor: cronMonitor })
			.from(cronExecution)
			.innerJoin(cronMonitor, eq(cronMonitor.id, cronExecution.monitorId))
			.where(and(eq(cronExecution.status, "running"), eq(cronMonitor.active, true), isNotNull(cronMonitor.maxRuntimeSeconds)));
		for (const { exec, monitor } of running) {
			if (!exec.startedAt || now.getTime() - exec.startedAt.getTime() <= monitor.maxRuntimeSeconds! * 1000) continue;
			const [marked] = await db.update(cronExecution).set({ status: "stuck" }).where(and(eq(cronExecution.id, exec.id), eq(cronExecution.status, "running"))).returning();
			if (!marked) continue;
			stuck++;
			await db.update(cronMonitor).set({ status: "stuck", updatedAt: now }).where(eq(cronMonitor.id, monitor.id));
			await this.alert(monitor, "stuck", now);
			this.deps.broker.publish(`ws:${monitor.workspaceId}`, "monitor.run", { type: "monitor.cron.changed", cronId: monitor.id, status: "stuck" });
			await this.statusChanged(monitor);
		}
		return { late, stuck };
	}

	start(leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
		if (this.timer) return;
		const run = () => void leader("cron-monitors", async () => void (await this.check())).catch((err) => console.error(JSON.stringify({ tag: "cron_checker_failed", error: String(err) })));
		this.timer = setInterval(run, CHECKER_INTERVAL_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** Pings and executions past the workspace's run retention. */
	async sweep(now = new Date()): Promise<void> {
		await this.deps.db.execute(sql`
			delete from cron_ping p using cron_monitor m left join monitor_settings s on s.workspace_id = m.workspace_id
			where p.monitor_id = m.id and p.received_at < ${now.toISOString()}::timestamptz - make_interval(days => coalesce(s.run_retention_days, 30))`);
		await this.deps.db.execute(sql`
			delete from cron_execution e using cron_monitor m left join monitor_settings s on s.workspace_id = m.workspace_id
			where e.monitor_id = m.id and e.status <> 'running' and e.created_at < ${now.toISOString()}::timestamptz - make_interval(days => coalesce(s.run_retention_days, 30))`);
	}
}
