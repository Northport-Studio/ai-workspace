import { expectedIntervalSeconds } from "@yard/monitors";
import type { HealthStatus } from "@yard/shared/contract";
import { combineMemberStates, type ComponentState } from "@yard/shared/status";
import { healthMessage } from "../automations/health.ts";

/**
 * How a status page component's monitors become one state (ported from Internalize's member-state.ts). Pure, so a
 * healthy-vs-stale-vs-down decision is tested without a database; `Status.componentStates` feeds it.
 */

export type MemberState = "operational" | "degraded" | "down" | "unknown";

/**
 * An automation's health block (A63): what its last run's `health` step said (`automation.last_health`). A paused one
 * says nothing (unknown), as a paused cron monitor.
 */
export function deriveAutomationState(row: { lastHealth: HealthStatus | null; enabled: boolean } | undefined): MemberState {
	if (!row || !row.enabled || !row.lastHealth) return "unknown";
	return row.lastHealth === "up" ? "operational" : row.lastHealth;
}

const HEALTH_OF: Record<ComponentState, HealthStatus> = { operational: "up", degraded: "degraded", down: "down", maintenance: "unknown", unknown: "unknown" };

/**
 * A page's health and the message under it, from its components: the worst known one, and "API is down." by the
 * components' names (a health block names its component), null when everything known is up.
 */
export function pageHealth(components: readonly { name: string; state: ComponentState }[]): { health: HealthStatus; message: string | null } {
	const items = components.map((c) => ({ title: c.name, health: HEALTH_OF[c.state] }));
	const known = items.filter((i) => i.health !== "unknown");
	const health: HealthStatus = !known.length ? "unknown" : known.some((i) => i.health === "down") ? "down" : known.some((i) => i.health === "degraded") ? "degraded" : "up";
	return { health, message: healthMessage(items) };
}

/** A monitor without a schedule (run on demand or by webhook) is stale after a day without a run. */
export const DEFAULT_STALENESS_MS = 24 * 60 * 60 * 1000;
/** A late scheduler tick or a slow run is not staleness: never within ten minutes. */
const MIN_STALENESS_MS = 10 * 60 * 1000;
const MAX_STALENESS_MS = 7 * 24 * 60 * 60 * 1000;

/** About twice the schedule's interval, clamped to [10 min, 7 d]; a day when there is no usable schedule. */
export function stalenessMsForSchedule(schedule: string | null | undefined, timezone = "UTC"): number {
	if (!schedule) return DEFAULT_STALENESS_MS;
	let seconds: number | null = null;
	try {
		seconds = expectedIntervalSeconds(schedule, timezone);
	} catch {
		seconds = null;
	}
	if (!seconds || seconds <= 0) return DEFAULT_STALENESS_MS;
	return Math.min(MAX_STALENESS_MS, Math.max(MIN_STALENESS_MS, seconds * 2000));
}

const DOWN_RUNS = new Set(["failed", "timeout", "error"]);

/**
 * A flow from its newest finished run (`running` never reaches here): passed → operational, failed / timeout /
 * error → down, inconclusive (the runner could not tell) → unknown, and a run older than the staleness → unknown.
 */
export function deriveFlowState(lastFinished: { status: string; startedAt: Date | string } | null, nowMs: number, stalenessMs: number): MemberState {
	if (!lastFinished) return "unknown";
	if (nowMs - new Date(lastFinished.startedAt).getTime() > stalenessMs) return "unknown";
	if (DOWN_RUNS.has(lastFinished.status)) return "down";
	return lastFinished.status === "passed" ? "operational" : "unknown";
}

/** A cron monitor from its status: healthy → operational; late, failed, stuck → down; new or paused → unknown. */
export function deriveCronState(job: { status: string; active: boolean } | undefined): MemberState {
	if (!job || !job.active) return "unknown";
	if (job.status === "healthy") return "operational";
	if (job.status === "late" || job.status === "failed" || job.status === "stuck") return "down";
	return "unknown";
}

/** A component: its monitors combined, unless maintenance is in progress for it. */
export function deriveComponentState(members: MemberState[], inMaintenance: boolean): ComponentState {
	if (inMaintenance) return "maintenance";
	// A slow health block (degraded) counts as up for "how many are down", then makes an up component degraded.
	const state = combineMemberStates(members.map((m) => (m === "degraded" ? "operational" : m)));
	return state === "operational" && members.includes("degraded") ? "degraded" : state;
}
