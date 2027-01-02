/**
 * Running an automation on the merged engine (A55). The API has no runtime: it asks the project's runner
 * (`automations.run`), which runs the `.flow` in the project's box, and keeps what came back in `automation_run`.
 * Notify steps, approvals, waits, agent turns and nested automations come back to the API: notifications are delivered
 * here (a test run's only to the person testing), and a run that waits resumes with its stored outcomes (never ones a
 * client sends).
 *
 * Dual run (A55): until cut-over the action, health-check flow or cron monitor an automation was made from keeps
 * running as before. Its schedule, webhook and events start runs here only with `AUTOMATIONS_ENGINE=on`; a person
 * starting it by hand always can.
 */
import { newId, RequestError, workspaceHref } from "@yard/shared";
import type { AutomationRun, AutomationStepOutcome, FlowBundle, HealthStatus } from "@yard/shared/contract";
import { AUTOMATIONS_FEATURE, type AutomationRunResult, type FlowStepOutcomeWire } from "@yard/shared/protocol";
import { and, desc, eq, sql } from "drizzle-orm";
import { actionSecret, automation, automationRun, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { pick } from "../actions/secrets.ts";
import { actionSecretName } from "../actions/secrets.ts";
import { automationPost } from "../inbox/produce.ts";
import { nextAlertState, workspaceAudience } from "../monitors/alerts.ts";
import { monitorRunner } from "../monitors/runner-call.ts";
import { notify } from "../notify.ts";
import { customerSecretForRunner, requireOpener, type SealedForRunner } from "../vault.ts";
import type { AutomationRow } from "./index.ts";

export type AutomationRunRow = typeof automationRun.$inferSelect;
type Deps = Pick<AppDeps, "db" | "links" | "env" | "broker" | "sealed" | "secrets" | "vaults">;

export type RunTrigger = { type: "manual" | "schedule" | "webhook" | "event" | "ping"; [k: string]: unknown };

/** Whether something other than a person may start this automation on the merged engine now (dual run). */
export function engineRuns(deps: Pick<AppDeps, "env">, row: Pick<AutomationRow, "legacyIds">): boolean {
	return row.legacyIds.length === 0 || deps.env.AUTOMATIONS_ENGINE === "on";
}

export const runnerOutdated = () => new RequestError(409, "runner_outdated", "This project's computer is too old to run automations: update it (yard update on its machine).");

const stepView = (o: FlowStepOutcomeWire): AutomationStepOutcome => ({
	id: o.id,
	name: o.name,
	type: o.type,
	status: o.status,
	durationMs: o.durationMs ?? null,
	error: o.error ?? null,
	...(o.health ? { health: o.health } : {}),
	...(o.skipReason ? { skipReason: o.skipReason } : {}),
});

export function runView(r: AutomationRunRow): AutomationRun {
	return {
		id: r.id,
		automationId: r.objectId,
		status: r.status,
		health: r.health,
		test: r.test,
		trigger: String((r.trigger as { type?: unknown }).type ?? "manual"),
		waitingFor: r.waitingFor,
		error: r.error,
		steps: (r.outcomes as FlowStepOutcomeWire[]).map(stepView),
		startedAt: r.startedAt.toISOString(),
		finishedAt: r.finishedAt?.toISOString() ?? null,
	};
}

/**
 * The secrets a flow's steps name, as action secrets resolve them (a step's own, then the action's, then the
 * project's). Sealed values go sealed; values stored before the vault go plain and are masked the same way.
 */
async function secretsOf(deps: Deps, row: AutomationRow, runnerId: string): Promise<{ sealed: Record<string, SealedForRunner>; plain: Record<string, string> }> {
	const sealed: Record<string, SealedForRunner> = {};
	const plain: Record<string, string> = {};
	const named = row.spec.steps.filter((s) => s.secrets.length);
	if (!named.length || !row.projectId) return { sealed, plain };
	const rows = await deps.db.select().from(actionSecret).where(eq(actionSecret.workspaceId, row.projectId));
	const owner = { id: row.legacyIds.find((id) => id.startsWith("act_")) ?? row.objectId, slug: row.slug };
	let checked = false;
	for (const step of named) {
		for (const name of step.secrets) {
			if (sealed[name] || plain[name] !== undefined) continue;
			const s = pick(rows, name, owner, step.id);
			const found = s && !s.empty ? await customerSecretForRunner(deps, "org", s.orgId, actionSecretName(s.id)) : null;
			if (!s || !found) throw new RequestError(409, "missing_secret", `${name} needs a value before "${step.name}" can run: open the automation and set it there.`);
			if (found.sealed) {
				if (!checked) await requireOpener(deps, s.orgId, runnerId);
				checked = true;
				sealed[name] = found.sealed;
			} else plain[name] = found.plain;
		}
	}
	return { sealed, plain };
}

async function projectHrefOf(deps: Pick<AppDeps, "db">, projectId: string): Promise<string> {
	const [ws] = await deps.db.select({ slug: workspace.slug, orgSlug: sql<string>`(select slug from org where org.id = ${workspace.orgId})` }).from(workspace).where(eq(workspace.id, projectId));
	return ws ? `${workspaceHref(ws.orgSlug, ws.slug)}/automations` : "/";
}

export interface StartRun {
	trigger: RunTrigger;
	inputs?: Record<string, unknown>;
	test?: boolean;
	userId?: string | null;
	/** A waiting run to go on with (its stored outcomes). */
	resume?: AutomationRunRow;
	/** Starts at this step (its id): the ones before it are skipped. Ignored on a resume. */
	fromStep?: string;
}

/** The steps before `fromStep` as skipped outcomes, for the engine to go on after; none when it is the first or not in the flow. */
export function skippedBefore(steps: readonly { id: string; name: string; type: string }[], fromStep: string | undefined, at = new Date().toISOString()): FlowStepOutcomeWire[] | undefined {
	const index = fromStep ? steps.findIndex((s) => s.id === fromStep) : -1;
	if (index <= 0) return undefined;
	return steps.slice(0, index).map((s) => ({ id: s.id, name: s.name, type: s.type, status: "skipped" as const, startedAt: at, durationMs: 0, output: {}, error: null, log: [`Run from ${fromStep}`] }));
}

/**
 * Starts a run and returns its row at once (`running`); `done` resolves when the runner answered and the row, the
 * index's health and the alerts are updated. Throws before inserting anything when the computer is offline, too old,
 * or a secret is missing.
 */
export async function startAutomationRun(deps: Deps, row: AutomationRow, start: StartRun): Promise<{ run: AutomationRunRow; done: Promise<AutomationRunRow> }> {
	if (!row.projectId) throw new RequestError(404, "automation_not_found", "Automation not found.");
	// Written by an agent and not turned on by a person yet: nothing starts it, not even by hand.
	if (row.draft) throw new RequestError(409, "automation_draft", "This automation is a draft: review it and turn it on first.");
	if (start.trigger.type !== "manual" && !row.enabled) throw new RequestError(409, "automation_off", "This automation is off.");
	if (start.trigger.type !== "manual" && !engineRuns(deps, row)) throw new RequestError(409, "automations_engine_off", "This automation still runs as it did before (dual run is off).");
	const target = await monitorRunner(deps, row.projectId);
	const features = deps.links.capabilities(target.runnerId)?.features;
	if (features && !features.includes(AUTOMATIONS_FEATURE)) throw runnerOutdated();
	const { sealed, plain } = await secretsOf(deps, row, target.runnerId);
	const test = start.test ?? false;
	const resumeFrom = start.resume ? (start.resume.outcomes as FlowStepOutcomeWire[]).map(({ waiting: _w, ...o }) => o) : skippedBefore(row.spec.steps, start.fromStep);
	const inputs = start.resume ? start.resume.inputs : withDefaults(row.spec, start.inputs ?? {});
	const [run] = await deps.db
		.insert(automationRun)
		.values({ id: start.resume?.id ?? newId("atr"), objectId: row.objectId, projectId: row.projectId, test, trigger: start.trigger, inputs, startedBy: start.userId ?? null })
		.onConflictDoUpdate({ target: automationRun.id, set: { status: "running", waitingFor: null, error: null } })
		.returning();
	const done = (async (): Promise<AutomationRunRow> => {
		let result: AutomationRunResult | null = null;
		let error: string | null = null;
		try {
			result = await deps.links.call(
				target.runnerId,
				"automations.run",
				{
					workspaceId: row.projectId!,
					runId: run!.id,
					slug: row.slug,
					flow: row.spec as unknown as Record<string, unknown>,
					inputs,
					trigger: start.trigger,
					env: {},
					...(Object.keys(sealed).length ? { sealedEnv: sealed } : {}),
					...(Object.keys(plain).length ? { secretEnv: plain } : {}),
					...(resumeFrom ? { resumeFrom } : {}),
					test,
					allowPrivate: target.allowPrivate,
					timeoutMs: 30 * 60_000,
				},
				{ timeoutMs: 31 * 60_000 },
			);
		} catch (err) {
			error = err instanceof RequestError && err.code === "unknown_method" ? "runner_outdated" : String(err instanceof Error ? err.message : err).slice(0, 500);
		}
		const waiting = result?.outcomes.find((o) => o.waiting)?.waiting?.label ?? null;
		const [saved] = await deps.db
			.update(automationRun)
			.set(result ? { status: result.status, health: result.health, outcomes: result.outcomes, waitingFor: waiting, finishedAt: result.status === "waiting" ? null : new Date() } : { status: "error", error, finishedAt: new Date() })
			.where(eq(automationRun.id, run!.id))
			.returning();
		if (result) {
			await deliverNotifications(deps, row, result, test ? (start.userId ?? null) : null);
			if (!test && result.status !== "waiting") await recordHealth(deps, row, result.status === "stopped" ? null : result.health);
		}
		return saved!;
	})();
	return { run: run!, done };
}

function withDefaults(spec: FlowBundle, inputs: Record<string, unknown>): Record<string, unknown> {
	const out = { ...inputs };
	for (const i of spec.inputs) if (out[i.name] === undefined && i.default !== undefined) out[i.name] = i.default;
	return out;
}

/** Notify steps: a test run's to the person testing; otherwise to everyone who can see the project (their Inbox). */
async function deliverNotifications(deps: Deps, row: AutomationRow, result: AutomationRunResult, tester: string | null): Promise<void> {
	if (!result.notifications.length || !row.projectId) return;
	const userIds = tester ? [tester] : await workspaceAudience(deps, row.projectId);
	const href = await projectHrefOf(deps, row.projectId);
	for (const n of result.notifications) await automationPost(deps, userIds, { projectId: row.projectId, title: row.spec.title, body: n.message, href });
}

/**
 * Health (A62, decision 3): what the run's `health` block said goes on the index row; a fail streak past the flow's
 * threshold alerts everyone who can see the project (Inbox), once per cooldown, and a recovery says so.
 */
export async function recordHealth(deps: Deps, row: AutomationRow, health: HealthStatus | null, now = new Date()): Promise<void> {
	const hasHealth = row.spec.steps.some((s) => s.type === "health");
	const outcome = health === null || !hasHealth || health === "unknown" ? "skip" : health === "down" ? "fail" : "pass";
	const settings = row.spec.alerts ?? { enabled: true, failThreshold: 1, cooldownMinutes: 30, notifyRecovery: true };
	const decision = nextAlertState(row.alertState, settings, outcome, now);
	await deps.db
		.update(automation)
		.set({ lastRunAt: now, ...(hasHealth && health ? { lastHealth: health } : {}), alertState: decision.state })
		.where(eq(automation.objectId, row.objectId));
	if (!decision.send || !row.projectId) return;
	const href = await projectHrefOf(deps, row.projectId);
	const subject = `automation:${row.objectId}`;
	const title = decision.send === "failing" ? `${row.spec.title} is down` : `${row.spec.title} recovered`;
	const body = decision.send === "failing" ? `The last ${decision.state.failStreak} run(s) of its health check failed.` : "The last run passed.";
	for (const userId of await workspaceAudience(deps, row.projectId)) await notify(deps as AppDeps, { userId, workspaceId: row.projectId, kind: "monitor", title, body, href, subject });
}

export async function runsOf(deps: Pick<AppDeps, "db">, objectId: string, limit = 50): Promise<AutomationRunRow[]> {
	return deps.db.select().from(automationRun).where(eq(automationRun.objectId, objectId)).orderBy(desc(automationRun.startedAt)).limit(limit);
}

export async function runById(deps: Pick<AppDeps, "db">, runId: string): Promise<AutomationRunRow | null> {
	const [r] = await deps.db.select().from(automationRun).where(eq(automationRun.id, runId));
	return r ?? null;
}

/** Stops a running run on the runner; a waiting one just ends. */
export async function stopAutomationRun(deps: Deps, run: AutomationRunRow): Promise<AutomationRunRow> {
	if (run.status === "running") {
		const target = await monitorRunner(deps, run.projectId).catch(() => null);
		if (target) await deps.links.call(target.runnerId, "automations.stop", { workspaceId: run.projectId, runId: run.id }, { timeoutMs: 15_000 }).catch(() => undefined);
	}
	if (run.status !== "running" && run.status !== "waiting") return run;
	const [saved] = await deps.db
		.update(automationRun)
		.set({ status: "stopped", waitingFor: null, finishedAt: new Date() })
		.where(and(eq(automationRun.id, run.id), sql`${automationRun.status} in ('running', 'waiting')`))
		.returning();
	return saved ?? run;
}
