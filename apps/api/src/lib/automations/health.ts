/**
 * Health checks and heartbeats (A62). Per decision 3 a health check is a flow with a `health` block, which yields a
 * health status; a status page collects the statuses and shows a message when one is not up. Until cut-over the old
 * rows keep running (health-check flows, cron monitors), so each check reads whichever ran last: the old row's last run
 * or the merged engine's (`automation.last_health`). One entry per check: an automation made from an old row is shown
 * once.
 */
import { heartbeatState } from "@yard/monitors";
import { type HealthCheckView, type HealthOverview, type HealthStatus, type HeartbeatView, healthOfHeartbeat, statusPageHealth } from "@yard/shared/contract";
import { desc, eq, inArray } from "drizzle-orm";
import { automation, cronMonitor, flow, flowRun } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

type FlowRunStatus = (typeof flowRun.$inferSelect)["status"];

/** A health-check flow's last run as a health status. */
export function healthOfFlowRun(status: FlowRunStatus | null | undefined): HealthStatus {
	if (status === "passed") return "up";
	if (status === "failed" || status === "timeout" || status === "error") return "down";
	return "unknown";
}

const scheduleOf = (triggers: readonly { type: string; every?: string; cron?: string }[]): string | null => {
	const s = triggers.find((t) => t.type === "schedule");
	return s ? (s.every ? `every ${s.every}` : (s.cron ?? null)) : null;
};

/** What the status page shows under the statuses: null when everything known is up. */
export function healthMessage(items: readonly { title: string; health: HealthStatus }[]): string | null {
	const down = items.filter((i) => i.health === "down").map((i) => i.title);
	const degraded = items.filter((i) => i.health === "degraded").map((i) => i.title);
	const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));
	if (down.length) return `${list(down)} ${down.length === 1 ? "is" : "are"} down.`;
	if (degraded.length) return `${list(degraded)} ${degraded.length === 1 ? "is" : "are"} slow.`;
	return null;
}

export async function healthOverview(deps: Pick<AppDeps, "db" | "env">, projectId: string, now = new Date()): Promise<HealthOverview> {
	const { db } = deps;
	const indexed = await db.select().from(automation).where(eq(automation.projectId, projectId)).orderBy(automation.slug);
	const flows = await db.select().from(flow).where(eq(flow.workspaceId, projectId)).orderBy(flow.name);
	const crons = await db.select().from(cronMonitor).where(eq(cronMonitor.workspaceId, projectId)).orderBy(cronMonitor.name);
	const lastRuns = new Map<string, { status: FlowRunStatus; startedAt: Date }>();
	if (flows.length) {
		for (const r of await db.select({ flowId: flowRun.flowId, status: flowRun.status, startedAt: flowRun.startedAt }).from(flowRun).where(inArray(flowRun.flowId, flows.map((f) => f.id))).orderBy(desc(flowRun.startedAt))) {
			if (r.status !== "running" && !lastRuns.has(r.flowId)) lastRuns.set(r.flowId, r);
		}
	}
	const byLegacy = new Map(indexed.flatMap((a) => a.legacyIds.map((id) => [id, a] as const)));

	const checks: HealthCheckView[] = [];
	for (const f of flows) {
		const a = byLegacy.get(f.id);
		const old = lastRuns.get(f.id);
		// Whichever ran last wins: the old flow, or its automation on the merged engine.
		const merged = a?.lastHealth && a.lastRunAt && (!old || a.lastRunAt > old.startedAt);
		checks.push({
			id: a?.objectId ?? f.id,
			source: merged ? "automation" : "flow",
			title: f.name,
			health: merged ? a!.lastHealth! : healthOfFlowRun(old?.status),
			enabled: f.active,
			schedule: f.schedule ? (/^\d+[smhd]$/.test(f.schedule) ? `every ${f.schedule}` : f.schedule) : null,
			lastRunAt: (merged ? a!.lastRunAt : old?.startedAt)?.toISOString() ?? null,
			nextRunAt: f.nextRunAt?.toISOString() ?? null,
			steps: f.steps.length,
			alerting: f.alertState.alerting || !!a?.alertState.alerting,
		});
	}
	for (const a of indexed) {
		if (a.legacyIds.some((id) => id.startsWith("flw_") || id.startsWith("cmon_"))) continue;
		const health = a.spec.steps.find((s) => s.type === "health");
		if (!health) continue;
		checks.push({
			id: a.objectId,
			source: "automation",
			title: a.spec.title,
			health: a.lastHealth ?? "unknown",
			enabled: a.enabled,
			schedule: scheduleOf(a.trigger),
			lastRunAt: a.lastRunAt?.toISOString() ?? null,
			nextRunAt: a.nextRunAt?.toISOString() ?? null,
			steps: a.spec.steps.filter((s) => s.type !== "health").length,
			alerting: a.alertState.alerting,
			...(health.type === "health" && health.component ? { component: health.component } : {}),
		});
	}

	const heartbeats: HeartbeatView[] = [];
	const base = deps.env.PUBLIC_API_URL;
	for (const c of crons) {
		const a = byLegacy.get(c.id);
		heartbeats.push({
			id: a?.objectId ?? c.id,
			source: "cron",
			title: c.name,
			health: healthOfHeartbeat(c.status),
			state: c.status,
			enabled: c.active,
			schedule: c.schedule,
			lastPingAt: c.lastPingAt?.toISOString() ?? null,
			dueAt: c.nextExpectedAt?.toISOString() ?? null,
			pingUrl: `${base}/v1/ping/${c.pingToken}`,
		});
	}
	for (const a of indexed) {
		if (a.kind !== "heartbeat" || a.legacyIds.some((id) => id.startsWith("cmon_"))) continue;
		const ping = a.trigger.find((t) => t.type === "ping");
		if (!ping || ping.type !== "ping") continue;
		// Pings reach the cron monitors until cut-over: one made on the merged engine has none recorded yet.
		const { state, dueAt } = heartbeatState(ping, { lastPingAt: null }, now);
		heartbeats.push({
			id: a.objectId,
			source: "automation",
			title: a.spec.title,
			health: a.enabled ? healthOfHeartbeat(state) : "unknown",
			state: a.enabled ? state : "paused",
			enabled: a.enabled,
			schedule: ping.schedule,
			lastPingAt: null,
			dueAt: dueAt?.toISOString() ?? null,
			pingUrl: a.pingToken ? `${base}/v1/ping/${a.pingToken}` : null,
		});
	}

	const all = [...checks.filter((c) => c.enabled), ...heartbeats.filter((h) => h.enabled)];
	return { checks, heartbeats, overall: statusPageHealth(all.map((i) => i.health)), message: healthMessage(all) };
}
