/**
 * Triggers (A56): schedules, webhook tokens and events of indexed automations. What a flow's triggers mean is pure
 * (`@yard/monitors` triggers.ts); this keeps the index row in step (`nextRunAt`, the tokens) and starts runs.
 *
 * Dual run: an automation made from an action, health-check flow or cron monitor is started by its schedule, webhook
 * or an event only with `AUTOMATIONS_ENGINE=on` (the old row keeps running either way until cut-over); one made on
 * the merged engine always is. Pings (`/v1/ping/<token>`) still go to the cron monitors.
 */
import { RequestError } from "@yard/shared";
import { type FlowEvent, eventMatches, newTriggerToken, nextRunOf, triggerProblems } from "@yard/monitors";
import type { AutomationTriggers } from "@yard/shared/contract";
import type { EntityEvent } from "@yard/shared/entity";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import { automation, object } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { registerApiSystem } from "../entities/systems.ts";
import type { AutomationRow } from "./index.ts";
import { engineRuns, startAutomationRun } from "./run.ts";

type Deps = Parameters<typeof startAutomationRun>[0] & Pick<AppDeps, "scheduler">;

/** An automation in the trash starts nothing, whatever it was set to. */
const notTrashed = sql`not exists (select 1 from ${object} where ${object.id} = ${automation.objectId} and ${object.deletedAt} is not null)`;

/** The tokens and next run a row should have for its triggers; null for what stays as it is. */
export function triggerColumns(row: Pick<AutomationRow, "trigger" | "webhookToken" | "pingToken">, now = new Date()): { nextRunAt: Date | null; webhookToken?: string; pingToken?: string } {
	const out: { nextRunAt: Date | null; webhookToken?: string; pingToken?: string } = { nextRunAt: nextRunOf(row.trigger, now) };
	if (!row.webhookToken && row.trigger.some((t) => t.type === "webhook")) out.webhookToken = newTriggerToken("whk");
	if (!row.pingToken && row.trigger.some((t) => t.type === "ping")) out.pingToken = newTriggerToken("png");
	return out;
}

/** Brings a row's next run and tokens in step with its triggers (after an edit, or when it is enabled). */
export async function syncTriggers(deps: Pick<AppDeps, "db">, row: AutomationRow, now = new Date()): Promise<AutomationRow> {
	const cols = triggerColumns(row, now);
	const [saved] = await deps.db
		.update(automation)
		.set({ ...cols, nextRunAt: row.enabled ? cols.nextRunAt : null })
		.where(eq(automation.objectId, row.objectId))
		.returning();
	return saved ?? row;
}

export function triggersView(deps: Pick<AppDeps, "env">, row: AutomationRow): AutomationTriggers {
	const base = deps.env.PUBLIC_API_URL;
	return {
		triggers: row.trigger,
		webhookUrl: row.webhookToken ? `${base}/v1/hooks/automations/${row.webhookToken}` : null,
		// Until cut-over a ping still goes to the cron monitor that holds the same token.
		pingUrl: row.pingToken ? `${base}/v1/ping/${row.pingToken}` : null,
		nextRunAt: row.nextRunAt?.toISOString() ?? null,
		problems: triggerProblems(row.trigger),
	};
}

/** A webhook call: the row whose token it is, if it is enabled and has a webhook trigger. 404 for anything else. */
export async function fireWebhook(deps: Deps, token: string, body: unknown): Promise<{ runId: string }> {
	if (!/^whk_[A-Za-z0-9]{32}$|^[A-Za-z0-9_-]{16,80}$/.test(token)) throw new RequestError(404, "not_found", "Not found.");
	const [row] = await deps.db.select().from(automation).where(and(eq(automation.webhookToken, token), notTrashed));
	if (!row || !row.enabled || !row.trigger.some((t) => t.type === "webhook")) throw new RequestError(404, "not_found", "Not found.");
	if (!engineRuns(deps, row)) throw new RequestError(404, "not_found", "Not found.");
	const payload = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
	const { run } = await startAutomationRun(deps, row, { trigger: { type: "webhook", body: payload } });
	return { runId: run.id };
}

/** An event of a project: every enabled automation with an event trigger that matches it starts a run. */
export async function fireEvent(deps: Deps, projectId: string, event: FlowEvent): Promise<string[]> {
	const rows = await deps.db.select().from(automation).where(and(eq(automation.projectId, projectId), eq(automation.enabled, true), notTrashed));
	const started: string[] = [];
	for (const row of rows) {
		if (!engineRuns(deps, row) || !row.trigger.some((t) => eventMatches(t, event))) continue;
		try {
			const { run } = await startAutomationRun(deps, row, { trigger: { type: "event", event: event.name, ...(event.fields ?? {}) } });
			started.push(run.id);
		} catch (err) {
			console.error(JSON.stringify({ tag: "automation_event_failed", automation: row.objectId, error: String(err instanceof Error ? err.message : err) }));
		}
	}
	return started;
}

/** An entity event as a flow event: `item.created`, `item.changed` (with the component), `item.deleted`, `action.run`. */
export function flowEventOf(e: Pick<EntityEvent, "kind" | "entityKind" | "component" | "entityId">): FlowEvent {
	const verb = e.kind === "entity.created" ? "created" : e.kind === "entity.deleted" ? "deleted" : e.kind === "action.run" ? "run" : "changed";
	return { name: `${e.entityKind}.${verb}`, fields: { id: e.entityId, ...(e.component ? { component: e.component } : {}) } };
}

/** Rows whose schedule is due: started, and their next run set. */
export async function tickSchedules(deps: Deps, now = new Date()): Promise<number> {
	const due = await deps.db
		.select()
		.from(automation)
		.where(and(eq(automation.enabled, true), isNotNull(automation.nextRunAt), lte(automation.nextRunAt, now), notTrashed))
		.limit(100);
	let started = 0;
	for (const row of due) {
		// Claim the slot first: another API process ticking at the same time sees the next one.
		const [claimed] = await deps.db
			.update(automation)
			.set({ nextRunAt: nextRunOf(row.trigger, new Date(now.getTime() + 1000)) })
			.where(and(eq(automation.objectId, row.objectId), eq(automation.nextRunAt, row.nextRunAt!)))
			.returning({ id: automation.objectId });
		if (!claimed || !engineRuns(deps, row)) continue;
		try {
			await startAutomationRun(deps, row, { trigger: { type: "schedule", at: row.nextRunAt!.toISOString() } });
			started++;
		} catch (err) {
			console.error(JSON.stringify({ tag: "automation_schedule_failed", automation: row.objectId, error: String(err instanceof Error ? err.message : err) }));
		}
	}
	return started;
}

/**
 * The schedule tick (leader only, every 30 s) and the event system. Rows made from old ones are skipped unless dual
 * run is on, so with the setting off this starts only automations made on the merged engine.
 */
export function startAutomationTriggers(deps: Deps): () => void {
	const stopTick = deps.scheduler.every("automation-schedules", 30_000, () => tickSchedules(deps), { firstMs: 60_000 });
	const unregister = registerApiSystem({
		id: "core.automations",
		reads: [],
		on: ["entity.created", "entity.deleted", "component.set", "action.run"],
		where: "api",
		run: async (_ctx, events) => {
			for (const e of events) if (e.workspaceId) await fireEvent(deps, e.workspaceId, flowEventOf(e));
		},
	});
	return () => {
		stopTick();
		unregister();
	};
}
