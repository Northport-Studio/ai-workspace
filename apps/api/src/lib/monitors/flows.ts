import { flowHref, newId, randomToken, RequestError } from "@yard/shared";
import type { CreateFlowBody, Flow, FlowListItem, FlowRunDetail, FlowRunResult, FlowRunSummary, FlowStep, MonitorAlertSettings, MonitorHealth, MonitorSource, PatchFlowBody, RunTrigger, StepResult } from "@yard/shared/contract";
import { DEFAULT_ALERT_SETTINGS, FlowStep as FlowStepSchema } from "@yard/shared/contract";
import { nextFireAt, scheduleProblem } from "@yard/monitors";
import { and, asc, desc, eq, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { flow, flowRun, flowStepResult, monitorEnvironment, monitorSettings, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import type { AppDeps } from "../../deps.ts";
import { entityChanged } from "../entities/systems.ts";
import type { MonitorAlerts } from "./alerts.ts";
import { nextAlertState } from "./alerts.ts";
import { type DraftPlace, environmentFor, type KnownEnvironments, knownEnvironments, resolveEnvironment } from "./environments.ts";
import { missingForFlow, missingSentence } from "./pending.ts";
import type { MonitorSources } from "./sources.ts";
import { callMonitor, monitorRunner, runnerFault } from "./runner-call.ts";
import { requireOpener, type SealedForRunner } from "../vault.ts";

export type FlowRow = typeof flow.$inferSelect;
export type FlowRunRow = typeof flowRun.$inferSelect;

/** How many runs a list row's sparkline draws. */
const RECENT_RUNS = 24;
/** Bodies stored per step, after the engine's own cap (50 000 characters). */
const BODY_CAP = 50 * 1024;
/** Flows started per scheduler tick, at most. */
const TICK_BATCH = 50;
/** How often the scheduler looks for due flows. */
export const SCHEDULER_INTERVAL_MS = 5_000;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export function runSummary(row: FlowRunRow): FlowRunSummary {
	return {
		id: row.id,
		flowId: row.flowId,
		status: row.status,
		triggeredBy: row.triggeredBy,
		environmentId: row.environmentId,
		runnerId: row.runnerId,
		reason: row.reason,
		durationMs: row.durationMs,
		responseTimeMs: row.responseTimeMs,
		failedStep: row.failedStep,
		startedAt: row.startedAt.toISOString(),
		finishedAt: iso(row.finishedAt),
	};
}

/** What a list or a canvas block says about a flow, from its last run. */
export function healthOf(row: Pick<FlowRow, "active" | "schedule">, last: FlowRunRow | null): MonitorHealth {
	if (!last) return row.active && row.schedule ? "new" : "new";
	if (last.status === "passed") return "passing";
	if (last.status === "failed" || last.status === "timeout" || last.status === "error") return "failing";
	if (last.status === "inconclusive") return "unknown";
	return row.active ? "passing" : "paused";
}

/** A run started by a person or an agent with another environment than the flow's own (its stored one, else the default). */
export function isTryOut(row: Pick<FlowRow, "environmentId">, run: Pick<FlowRunRow, "triggeredBy" | "environmentId">, defaultEnvironmentId: string | null): boolean {
	if (run.triggeredBy !== "manual" && run.triggeredBy !== "agent") return false;
	return (run.environmentId ?? null) !== (row.environmentId ?? defaultEnvironmentId);
}

/** Steps as stored: parsed against the contract so defaults are filled and nothing else is kept. */
export const normalizeSteps = (steps: unknown[]): FlowStep[] => steps.map((s) => FlowStepSchema.parse(s));

/** How long a run may take on the runner: every step's timeout times its attempts, plus a margin, at most 15 minutes. */
export function runTimeoutMs(steps: FlowStep[]): number {
	const total = steps.reduce((sum, s) => sum + s.timeoutMs * (1 + s.retries + 1) + s.retryDelayMs * (s.retries + 1), 0);
	return Math.min(15 * 60_000, Math.max(30_000, total + 30_000));
}

function capStep(step: StepResult): StepResult {
	if (!step.responseBody || step.responseBody.length <= BODY_CAP) return step;
	return { ...step, responseBody: `${step.responseBody.slice(0, BODY_CAP)}\n... [truncated]` };
}

/** `sealedEnv` only when there is something sealed: a runner older than the vault never sees the field. */
const sealedEnvParam = (sealed: Record<string, SealedForRunner>) => (Object.keys(sealed).length ? { sealedEnv: sealed } : {});

export class Flows {
	/** Runs in flight here, by run id: `monitor.step` events for them become live events on the workspace channel. */
	private readonly live = new Map<string, { workspaceId: string; flowId: string }>();
	private timer: ReturnType<typeof setInterval> | null = null;
	/** Runs started by the scheduler that have not finished (so a stop can wait for them in tests). */
	readonly pending = new Set<Promise<unknown>>();

	constructor(
		private readonly deps: AppDeps,
		private readonly alerts: MonitorAlerts,
		private readonly sources: MonitorSources,
	) {}

	install(): void {
		this.deps.links.on("monitor.step", (_runnerId, p) => {
			const run = this.live.get(p.runId);
			if (!run || run.workspaceId !== p.workspaceId) return;
			this.deps.broker.publish(`ws:${run.workspaceId}`, "monitor.run", { type: "monitor.run.step", flowId: run.flowId, runId: p.runId, step: p.step });
		});
	}

	// ---- reading -------------------------------------------------------------------------------------------------

	async get(id: string): Promise<FlowRow | null> {
		const [row] = await this.deps.db.select().from(flow).where(eq(flow.id, id));
		return row ?? null;
	}

	async lastRuns(flowIds: string[], perFlow = RECENT_RUNS): Promise<Map<string, FlowRunRow[]>> {
		const out = new Map<string, FlowRunRow[]>();
		if (!flowIds.length) return out;
		const rows = await this.deps.db
			.select()
			.from(flowRun)
			.where(and(inArray(flowRun.flowId, flowIds), sql`${flowRun.id} in (select id from (select id, row_number() over (partition by flow_id order by started_at desc) as n from flow_run where flow_id in ${flowIds}) r where r.n <= ${perFlow})`))
			.orderBy(desc(flowRun.startedAt));
		for (const r of rows) out.set(r.flowId, [...(out.get(r.flowId) ?? []), r]);
		return out;
	}

	/** What a draft flow still needs: the variables its steps use that its environment (its own, else the default) gives no value. Nothing for a live one. */
	missing(row: Pick<FlowRow, "liveAt" | "steps" | "environmentId">, known: KnownEnvironments): string[] {
		if (row.liveAt) return [];
		const envId = row.environmentId && known.byEnvironment.has(row.environmentId) ? row.environmentId : known.defaultId;
		return missingForFlow(row.steps, envId ? (known.byEnvironment.get(envId) ?? []) : null);
	}

	async missingOf(row: FlowRow): Promise<string[]> {
		return row.liveAt ? [] : this.missing(row, await knownEnvironments(this.deps, row.workspaceId));
	}

	/** `canEdit` shows the webhook token; viewers never get it, and a draft has none to show. */
	dto(row: FlowRow, last: FlowRunRow | null, canEdit: boolean, extra: { missing: string[]; sources: MonitorSource[] } = { missing: [], sources: [] }): Flow {
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			name: row.name,
			steps: row.steps,
			schedule: row.schedule,
			timezone: row.timezone,
			active: row.active,
			environmentId: row.environmentId,
			webhookToken: canEdit && row.liveAt ? row.webhookToken : null,
			alerts: row.alerts,
			health: row.active || last ? healthOf(row, last) : "paused",
			nextRunAt: iso(row.nextRunAt),
			lastRun: last ? runSummary(last) : null,
			liveAt: iso(row.liveAt),
			containerId: row.containerId,
			docId: row.docId,
			missing: extra.missing,
			ready: extra.missing.length === 0,
			sources: extra.sources,
			changedCount: extra.sources.filter((source) => source.changed).length,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	async list(workspaceId: string, canEdit: boolean): Promise<FlowListItem[]> {
		const rows = await this.deps.db.select().from(flow).where(eq(flow.workspaceId, workspaceId)).orderBy(asc(flow.name));
		const runs = await this.lastRuns(rows.map((r) => r.id));
		const known = rows.some((r) => !r.liveAt) ? await knownEnvironments(this.deps, workspaceId) : null;
		const sources = await this.sources.forMonitors("flow", rows.map((r) => r.id));
		const defaultEnvironment = rows.length ? ((await this.deps.db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, workspaceId), eq(monitorEnvironment.isDefault, true))))[0]?.id ?? null) : null;
		return rows.map((row) => {
			// A run by hand with another environment ("Run with") is a try-out: the list keeps saying how the flow does in its own.
			const recent = (runs.get(row.id) ?? []).filter((run) => !isTryOut(row, run, defaultEnvironment));
			const failed = recent.findIndex((run) => run.status === "passed");
			const streak = (failed < 0 ? recent : recent.slice(0, failed)).filter((run) => run.status !== "inconclusive" && run.status !== "running");
			const failStreak = row.liveAt ? row.alertState.failStreak : 0;
			const { steps, ...rest } = this.dto(row, recent[0] ?? null, canEdit, { missing: known ? this.missing(row, known) : [], sources: sources.get(row.id) ?? [] });
			return {
				...rest,
				stepCount: steps.length,
				recent: recent
					.slice()
					.reverse()
					.map((r) => ({ status: r.status, responseTimeMs: r.responseTimeMs, at: r.startedAt.toISOString() })),
				failStreak,
				// Kept in the alert state since the first failed run; a flow that was failing before that was kept says the oldest failed run still known.
				failingSince: failStreak > 0 ? (row.alertState.failingSince ?? streak[streak.length - 1]?.startedAt.toISOString() ?? null) : null,
			};
		});
	}

	async detail(row: FlowRow, canEdit: boolean): Promise<Flow> {
		const [last] = await this.deps.db.select().from(flowRun).where(eq(flowRun.flowId, row.id)).orderBy(desc(flowRun.startedAt)).limit(1);
		return this.dto(row, last ?? null, canEdit, { missing: await this.missingOf(row), sources: await this.sources.list({ kind: "flow", id: row.id }) });
	}

	async runs(flowId: string, limit: number, before?: string): Promise<{ runs: FlowRunSummary[]; nextCursor: string | null }> {
		const where = before ? and(eq(flowRun.flowId, flowId), lt(flowRun.startedAt, new Date(before))) : eq(flowRun.flowId, flowId);
		const rows = await this.deps.db.select().from(flowRun).where(where).orderBy(desc(flowRun.startedAt)).limit(limit + 1);
		const page = rows.slice(0, limit);
		return { runs: page.map(runSummary), nextCursor: rows.length > limit ? page[page.length - 1]!.startedAt.toISOString() : null };
	}

	async runDetail(run: FlowRunRow): Promise<FlowRunDetail> {
		const steps = await this.deps.db.select().from(flowStepResult).where(eq(flowStepResult.runId, run.id)).orderBy(asc(flowStepResult.index));
		return { ...runSummary(run), stepCount: run.stepCount, steps: steps.map((s) => s.result) };
	}

	async getRun(id: string): Promise<FlowRunRow | null> {
		const [row] = await this.deps.db.select().from(flowRun).where(eq(flowRun.id, id));
		return row ?? null;
	}

	// ---- writing -------------------------------------------------------------------------------------------------

	private async checkEnvironment(workspaceId: string, environmentId: string | null | undefined): Promise<void> {
		if (!environmentId) return;
		const [env] = await this.deps.db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.id, environmentId), eq(monitorEnvironment.workspaceId, workspaceId)));
		if (!env) throw new RequestError(400, "environment_not_found", "That environment is not in this workspace.");
	}

	private checkSchedule(schedule: string | null | undefined, timezone: string): void {
		if (!schedule) return;
		const problem = scheduleProblem(schedule, timezone);
		if (problem) throw new RequestError(400, "invalid_schedule", problem);
	}

	/** When a live, active, scheduled flow runs next; null otherwise (a draft never has a next run). */
	nextRun(row: Pick<FlowRow, "active" | "schedule" | "timezone" | "liveAt">, from = new Date()): Date | null {
		return row.liveAt && row.active && row.schedule ? nextFireAt(row.schedule, { from, timezone: row.timezone }) : null;
	}

	/** `draft`: made as a draft (never active until it is turned on), in a project or in a document of the workspace. Without it the flow is live at once. */
	async create(ws: { id: string; orgId: string }, body: CreateFlowBody, userId: string, draft?: DraftPlace): Promise<FlowRow> {
		const steps = normalizeSteps(body.steps ?? []);
		const timezone = body.timezone ?? "UTC";
		this.checkSchedule(body.schedule, timezone);
		await this.checkEnvironment(ws.id, body.environmentId);
		const alerts: MonitorAlertSettings = { ...DEFAULT_ALERT_SETTINGS, ...(body.alerts ?? {}) };
		const values = { schedule: body.schedule ?? null, timezone, active: draft ? false : (body.active ?? false), liveAt: draft ? null : new Date() };
		const [row] = await this.deps.db
			.insert(flow)
			.values({
				id: newId("flw"),
				orgId: ws.orgId,
				workspaceId: ws.id,
				name: body.name,
				steps,
				...values,
				environmentId: body.environmentId ?? null,
				webhookToken: randomToken(24),
				nextRunAt: this.nextRun(values),
				alerts,
				alertState: EMPTY_ALERT_STATE,
				containerId: draft?.containerId ?? null,
				docId: draft?.docId ?? null,
				createdBy: userId,
			})
			.returning();
		await this.changed(row!.workspaceId, row!.id, "entity.created");
		return row!;
	}

	async update(row: FlowRow, body: PatchFlowBody): Promise<FlowRow> {
		const next = {
			name: body.name ?? row.name,
			steps: body.steps ? normalizeSteps(body.steps) : row.steps,
			schedule: body.schedule === undefined ? row.schedule : body.schedule,
			timezone: body.timezone ?? row.timezone,
			// A draft is switched on by "Turn on", never by a patch.
			active: row.liveAt ? (body.active ?? row.active) : false,
			liveAt: row.liveAt,
			environmentId: body.environmentId === undefined ? row.environmentId : body.environmentId,
			alerts: body.alerts ? { ...row.alerts, ...body.alerts } : row.alerts,
		};
		this.checkSchedule(next.schedule, next.timezone);
		if (body.environmentId !== undefined) await this.checkEnvironment(row.workspaceId, body.environmentId);
		const scheduleChanged = next.schedule !== row.schedule || next.timezone !== row.timezone || next.active !== row.active;
		const [updated] = await this.deps.db
			.update(flow)
			.set({
				...next,
				...(scheduleChanged ? { nextRunAt: this.nextRun(next) } : {}),
				...(body.rotateWebhookToken ? { webhookToken: randomToken(24) } : {}),
				updatedAt: new Date(),
			})
			.where(eq(flow.id, row.id))
			.returning();
		await this.changed(row.workspaceId, row.id, "component.set");
		return updated!;
	}

	async remove(row: FlowRow): Promise<void> {
		await this.deps.db.delete(flow).where(eq(flow.id, row.id));
		await this.sources.removeFor({ kind: "flow", id: row.id });
		await this.changed(row.workspaceId, row.id, "entity.deleted");
	}

	/** Refuses while a draft still needs values, naming them. */
	async assertReady(row: FlowRow, what: string): Promise<void> {
		const missing = await this.missingOf(row);
		if (missing.length) throw new RequestError(409, "missing_values", `${missingSentence(missing)} Give ${missing.length === 1 ? "it a value" : "them values"} in its environment, then ${what}.`);
	}

	/**
	 * Turns a draft on: it is live from now, active, and scheduled from now. `place` moves it out of its project
	 * (the workspace merge) and says which document its block is in. A live flow is returned as it is.
	 */
	async turnOn(row: FlowRow, place?: { docId: string | null }): Promise<FlowRow> {
		if (row.liveAt) return row;
		await this.assertReady(row, "turn it on");
		const now = new Date();
		const next = { ...row, liveAt: now, active: true };
		const [updated] = await this.deps.db
			.update(flow)
			.set({ liveAt: now, active: true, nextRunAt: this.nextRun(next, now), alertState: EMPTY_ALERT_STATE, ...(place ? { containerId: null, docId: place.docId } : {}), updatedAt: now })
			.where(eq(flow.id, row.id))
			.returning();
		await this.changed(row.workspaceId, row.id, "component.set");
		return updated!;
	}

	/** Open tabs hear it; its entity (`monitor:flw_…`) is found by search as it now is. */
	private async changed(workspaceId: string, flowId: string, event: "entity.created" | "component.set" | "entity.deleted"): Promise<void> {
		this.deps.broker.publish(`ws:${workspaceId}`, "monitor.changed", { workspaceId, kind: "flow", id: flowId });
		await entityChanged(this.deps, { workspaceId, id: `monitor:${flowId}`, event });
	}

	// ---- running -------------------------------------------------------------------------------------------------

	/**
	 * Runs a flow on its workspace's runner and records the run. A run whose runner is offline, outdated or failed
	 * itself is `inconclusive`, never a failure of the target. `slot` (scheduled runs) makes a schedule slot run once
	 * even with several API processes: a second insert for the same slot finds the row taken and returns null.
	 */
	async run(row: FlowRow, input: { trigger: RunTrigger; userId?: string | null; slot?: Date | null; environmentId?: string | null; onStarted?: (runId: string) => void }): Promise<FlowRunRow | null> {
		const { db, broker } = this.deps;
		const environment = await environmentFor(this.deps, row.workspaceId, input.environmentId === undefined ? row.environmentId : input.environmentId);
		const [run] = await db
			.insert(flowRun)
			.values({ id: newId("frn"), flowId: row.id, workspaceId: row.workspaceId, status: "running", triggeredBy: input.trigger, triggeredByUser: input.userId ?? null, environmentId: environment?.id ?? null, slot: input.slot ?? null, stepCount: row.steps.length })
			.onConflictDoNothing()
			.returning();
		if (!run) return null;
		broker.publish(`ws:${row.workspaceId}`, "monitor.run", { type: "monitor.run.started", flowId: row.id, runId: run.id, triggeredBy: input.trigger });
		input.onStarted?.(run.id);
		let result: FlowRunResult | null = null;
		let reason: string | null = null;
		let runnerId: string | null = null;
		try {
			const target = await monitorRunner(this.deps, row.workspaceId);
			runnerId = target.runnerId;
			const { values, sealed, secretNames } = await resolveEnvironment(this.deps, row.orgId, environment);
			if (Object.keys(sealed).length) await requireOpener(this.deps, row.orgId, target.runnerId);
			this.live.set(run.id, { workspaceId: row.workspaceId, flowId: row.id });
			result = await callMonitor(
				this.deps,
				target.runnerId,
				"monitor.run",
				{ workspaceId: row.workspaceId, runId: run.id, steps: row.steps, env: values, ...sealedEnvParam(sealed), secretNames, allowPrivate: target.allowPrivate, probeUrl: `${this.deps.env.PUBLIC_API_URL}/v1/health`, timeoutMs: runTimeoutMs(row.steps) },
				runTimeoutMs(row.steps) + 15_000,
			);
		} catch (err) {
			reason = runnerFault(err) ?? "runner_error";
			if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "flow_run_failed", flowId: row.id, runId: run.id, error: String(err) }));
		} finally {
			this.live.delete(run.id);
		}
		const finished = await this.finish(row, run, result, reason, runnerId);
		// With another environment than its own the run is a try-out: it neither alerts nor counts as the flow failing.
		if (input.environmentId === undefined || (environment?.id ?? null) === ((await environmentFor(this.deps, row.workspaceId, row.environmentId))?.id ?? null)) await this.afterRun(row, finished, reason);
		return finished;
	}

	private async finish(row: FlowRow, run: FlowRunRow, result: FlowRunResult | null, reason: string | null, runnerId: string | null): Promise<FlowRunRow> {
		const { db, broker } = this.deps;
		const steps = (result?.steps ?? []).map(capStep);
		if (steps.length) await db.insert(flowStepResult).values(steps.map((s) => ({ runId: run.id, index: s.index, result: s }))).onConflictDoNothing();
		const failed = steps.find((s) => s.status !== "passed" && s.status !== "skipped");
		const times = steps.map((s) => s.responseTimeMs).filter((t): t is number => t !== null);
		const [done] = await db
			.update(flowRun)
			.set({
				status: result ? result.status : "inconclusive",
				reason: result ? null : reason,
				runnerId,
				durationMs: result ? result.durationMs : null,
				responseTimeMs: times.length ? Math.max(...times) : null,
				failedStep: failed ? failed.index : null,
				finishedAt: new Date(),
			})
			.where(eq(flowRun.id, run.id))
			.returning();
		broker.publish(`ws:${row.workspaceId}`, "monitor.run", { type: "monitor.run.finished", flowId: row.id, runId: run.id, run: runSummary(done!) });
		return done!;
	}

	/** Alert state after a run: inconclusive runs never count; a runner that cannot be reached alerts once per outage. */
	private async afterRun(row: FlowRow, run: FlowRunRow, reason: string | null): Promise<void> {
		// A draft's run is a try-out: it never alerts and keeps no alert state.
		if (!row.liveAt) return;
		if (reason === "runner_offline") {
			if (run.triggeredBy === "schedule") await this.runnerOffline(row);
			return;
		}
		if (run.runnerId) await this.runnerBack(row);
		const outcome = run.status === "passed" ? "pass" : run.status === "inconclusive" ? "skip" : "fail";
		const [fresh] = await this.deps.db.select({ alertState: flow.alertState, alerts: flow.alerts, name: flow.name }).from(flow).where(eq(flow.id, row.id));
		if (!fresh) return;
		const decision = nextAlertState(fresh.alertState, fresh.alerts, outcome, new Date());
		// Since when it fails: the start of the first failed run in a row, gone with the run that passes.
		// (A flow that was already failing before this was kept stays without it: the list then reads it from the runs.)
		if (outcome === "pass") decision.state = { ...decision.state, failingSince: null };
		else if (outcome === "fail") decision.state = { ...decision.state, failingSince: fresh.alertState.failStreak > 0 ? fresh.alertState.failingSince : run.startedAt.toISOString() };
		await this.deps.db.update(flow).set({ alertState: decision.state }).where(eq(flow.id, row.id));
		// Its status (passing, failing) reads the alert state: the entity's `Status` changed.
		await entityChanged(this.deps, { workspaceId: row.workspaceId, id: `monitor:${row.id}`, event: "component.set", component: "Status" }).catch(() => {});
		if (!decision.send) return;
		const [ws] = await this.deps.db.select({ slug: workspace.slug, orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const href = await this.flowHref(row.workspaceId, row.id);
		const failedStep = run.failedStep !== null ? row.steps[run.failedStep] : undefined;
		if (decision.send === "failing") {
			const [step] = run.failedStep !== null ? await this.deps.db.select().from(flowStepResult).where(and(eq(flowStepResult.runId, run.id), eq(flowStepResult.index, run.failedStep))) : [];
			const detail = step ? (step.result.error ?? (step.result.statusCode ? `HTTP ${step.result.statusCode}` : step.result.status)) : run.status;
			await this.alerts.send({
				orgId: ws?.orgId ?? row.orgId,
				workspaceId: row.workspaceId,
				monitorKind: "flow",
				monitorId: row.id,
				monitorName: fresh.name,
				event: "failing",
				title: `${fresh.name} is failing`,
				message: `${decision.state.failStreak} runs in a row failed${failedStep ? `, at step ${run.failedStep! + 1} (${failedStep.name || failedStep.method}): ${detail}` : "."}`,
				href,
			});
		} else {
			await this.alerts.send({ orgId: row.orgId, workspaceId: row.workspaceId, monitorKind: "flow", monitorId: row.id, monitorName: fresh.name, event: "recovered", title: `${fresh.name} recovered`, message: "The last run passed.", href });
		}
	}

	async flowHref(workspaceId: string, flowId: string): Promise<string> {
		const [ws] = await this.deps.db.select({ slug: workspace.slug, orgSlug: sql<string>`(select slug from org where org.id = ${workspace.orgId})` }).from(workspace).where(eq(workspace.id, workspaceId));
		return ws ? flowHref(ws.orgSlug, ws.slug, flowId) : "/";
	}

	/** One "runner offline" alert per outage, however many scheduled runs it costs. */
	private async runnerOffline(row: FlowRow): Promise<void> {
		const { db } = this.deps;
		await db.insert(monitorSettings).values({ workspaceId: row.workspaceId }).onConflictDoNothing();
		const [claimed] = await db
			.update(monitorSettings)
			.set({ runnerOfflineSince: sql`coalesce(${monitorSettings.runnerOfflineSince}, now())`, runnerOfflineAlerted: true })
			.where(and(eq(monitorSettings.workspaceId, row.workspaceId), eq(monitorSettings.runnerOfflineAlerted, false)))
			.returning();
		if (!claimed) return;
		const [ws] = await db.select({ runnerId: workspace.runnerId, slug: workspace.slug }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const href = (await this.flowHref(row.workspaceId, row.id)).replace(/\/flows\/[^/]+$/, "");
		await this.alerts.send({
			orgId: row.orgId,
			workspaceId: row.workspaceId,
			monitorKind: "runner",
			monitorId: ws?.runnerId ?? "none",
			monitorName: "Computer",
			event: "runner_offline",
			title: "Monitors are not running: the computer is offline",
			message: "This workspace's computer is offline, so its flows cannot run. Their runs are recorded as inconclusive, not as failures, until it is back.",
			href,
		});
	}

	private async runnerBack(row: FlowRow): Promise<void> {
		const { db } = this.deps;
		const [was] = await db
			.update(monitorSettings)
			.set({ runnerOfflineSince: null, runnerOfflineAlerted: false })
			.where(and(eq(monitorSettings.workspaceId, row.workspaceId), eq(monitorSettings.runnerOfflineAlerted, true)))
			.returning();
		if (!was) return;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const href = (await this.flowHref(row.workspaceId, row.id)).replace(/\/flows\/[^/]+$/, "");
		await this.alerts.send({ orgId: row.orgId, workspaceId: row.workspaceId, monitorKind: "runner", monitorId: ws?.runnerId ?? "none", monitorName: "Computer", event: "runner_online", title: "The computer is back: monitors run again", message: "This workspace's computer is online again, and its flows are running on schedule.", href });
	}

	/** One step on its own (the editor's "Run step"); nothing is stored. */
	async testStep(row: FlowRow, input: { step: FlowStep; index?: number; withPrevious: boolean; environmentId?: string | null }): Promise<StepResult> {
		const target = await monitorRunner(this.deps, row.workspaceId);
		const environment = await environmentFor(this.deps, row.workspaceId, input.environmentId === undefined ? row.environmentId : input.environmentId);
		const { values, sealed, secretNames } = await resolveEnvironment(this.deps, row.orgId, environment);
		if (Object.keys(sealed).length) await requireOpener(this.deps, row.orgId, target.runnerId);
		const index = Math.min(input.index ?? row.steps.length, row.steps.length);
		const steps = [...row.steps.slice(0, index), FlowStepSchema.parse(input.step)];
		const timeoutMs = runTimeoutMs(steps);
		const result = await callMonitor(
			this.deps,
			target.runnerId,
			"monitor.run",
			{ workspaceId: row.workspaceId, runId: newId("frn"), steps, only: index, withPrevious: input.withPrevious, env: values, ...sealedEnvParam(sealed), secretNames, allowPrivate: target.allowPrivate, probeUrl: `${this.deps.env.PUBLIC_API_URL}/v1/health`, timeoutMs },
			timeoutMs + 15_000,
		);
		const step = result.steps[0];
		if (!step) throw new RequestError(502, "monitor_failed", "The computer returned no result for the step.");
		return capStep(step);
	}

	// ---- scheduling ----------------------------------------------------------------------------------------------

	/**
	 * Starts the flows that are due. Under `cluster.leader("monitors")` one process does this at a time; the rows are
	 * claimed with `FOR UPDATE SKIP LOCKED` and moved to their next slot in the same transaction, and a run row is
	 * unique per flow and slot, so a slot never runs twice. Returns the runs started (their promises).
	 */
	async tick(now = new Date()): Promise<Promise<unknown>[]> {
		const { db } = this.deps;
		const due = await db.transaction(async (tx) => {
			const rows = await tx
				.select()
				.from(flow)
				.where(and(eq(flow.active, true), isNotNull(flow.liveAt), isNotNull(flow.schedule), isNotNull(flow.nextRunAt), lte(flow.nextRunAt, now)))
				.orderBy(asc(flow.nextRunAt))
				.limit(TICK_BATCH)
				.for("update", { skipLocked: true });
			const out: { row: FlowRow; slot: Date }[] = [];
			for (const row of rows) {
				const slot = row.nextRunAt!;
				// A flow that missed slots (the API was down) runs once now and goes on from the next slot after now.
				const next = nextFireAt(row.schedule!, { from: slot.getTime() < now.getTime() - 60_000 ? now : slot, timezone: row.timezone });
				await tx.update(flow).set({ nextRunAt: next }).where(eq(flow.id, row.id));
				out.push({ row, slot });
			}
			return out;
		});
		return due.map(({ row, slot }) => {
			const p = this.run(row, { trigger: "schedule", slot }).catch((err) => console.error(JSON.stringify({ tag: "flow_schedule_failed", flowId: row.id, error: String(err) })));
			this.pending.add(p);
			void p.finally(() => this.pending.delete(p));
			return p;
		});
	}

	start(leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
		if (this.timer) return;
		const run = () => void leader("monitors", async () => void (await this.tick())).catch((err) => console.error(JSON.stringify({ tag: "flow_scheduler_failed", error: String(err) })));
		this.timer = setInterval(run, SCHEDULER_INTERVAL_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** Deletes run history older than each workspace's retention (30 days unless set). */
	async sweep(now = new Date()): Promise<number> {
		const { db } = this.deps;
		const res = await db.execute(sql`
			delete from flow_run r
			using workspace w
			left join monitor_settings s on s.workspace_id = w.id
			where r.workspace_id = w.id
			  and r.started_at < ${now.toISOString()}::timestamptz - make_interval(days => coalesce(s.run_retention_days, 30))`);
		return (res as unknown as { count?: number; rowCount?: number }).count ?? (res as unknown as { rowCount?: number }).rowCount ?? 0;
	}
}
