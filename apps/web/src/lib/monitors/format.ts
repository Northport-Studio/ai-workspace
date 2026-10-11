/**
 * How monitors read: status words with their tone, schedules, durations. Plain functions, shared by the Monitors
 * view, the flow editor and the canvas blocks.
 */
import type { CronMonitor, CronMonitorStatus, FlowListItem, FlowRunStatus, MonitorHealth, StepStatus } from "@yard/shared/contract";
import type { StatusTone } from "@yard/shared/ui";

export interface StatusWord {
	label: string;
	tone: StatusTone;
}

const RUN: Record<FlowRunStatus, StatusWord> = {
	running: { label: "Running", tone: "info" },
	passed: { label: "Passed", tone: "ok" },
	failed: { label: "Failed", tone: "danger" },
	timeout: { label: "Timed out", tone: "danger" },
	error: { label: "Error", tone: "danger" },
	inconclusive: { label: "Inconclusive", tone: "warn" },
};

/** A run's verdict. */
export const runStatus = (status: FlowRunStatus): StatusWord => RUN[status];

const STEP: Record<StepStatus, StatusWord> = {
	passed: { label: "Passed", tone: "ok" },
	failed: { label: "Failed", tone: "danger" },
	timeout: { label: "Timed out", tone: "danger" },
	error: { label: "Error", tone: "danger" },
	skipped: { label: "Skipped", tone: "neutral" },
};

/** One step's result. */
export const stepStatus = (status: StepStatus): StatusWord => STEP[status];

const HEALTH: Record<MonitorHealth, StatusWord> = {
	new: { label: "Not run yet", tone: "neutral" },
	passing: { label: "Passing", tone: "ok" },
	failing: { label: "Failing", tone: "danger" },
	paused: { label: "Paused", tone: "neutral" },
	unknown: { label: "Inconclusive", tone: "warn" },
};

/**
 * What a flow's row says: running while a run is under way; paused when it has a schedule that is turned off; else its
 * health from the last run. A flow without a schedule runs on demand and is never "paused".
 */
export function flowStatus(flow: Pick<FlowListItem, "health" | "active" | "schedule">, running = false): StatusWord {
	if (running) return { label: "Running", tone: "info" };
	if (flow.schedule && !flow.active) return HEALTH.paused;
	return HEALTH[flow.health === "paused" ? "new" : flow.health];
}

const CRON: Record<CronMonitorStatus, StatusWord> = {
	new: { label: "Waiting for a ping", tone: "neutral" },
	healthy: { label: "Healthy", tone: "ok" },
	late: { label: "Late", tone: "warn" },
	stuck: { label: "Stuck", tone: "danger" },
	failed: { label: "Failed", tone: "danger" },
	paused: { label: "Paused", tone: "neutral" },
};

export const cronStatus = (status: CronMonitorStatus): StatusWord => CRON[status];

const UNIT: Record<string, [string, string]> = { s: ["sec", "sec"], m: ["min", "min"], h: ["hour", "hours"], d: ["day", "days"] };

/** `5m` → "Every 5 min", `1h` → "Every hour"; a cron expression as it is; none → "On demand". */
export function scheduleLabel(schedule: string | null | undefined): string {
	if (!schedule) return "On demand";
	const simple = /^(\d+)\s*([smhd])$/.exec(schedule.trim());
	if (!simple) return schedule;
	const n = Number(simple[1]);
	const [one, many] = UNIT[simple[2]!]!;
	if (n === 1) return simple[2] === "s" || simple[2] === "m" ? `Every 1 ${one}` : `Every ${one}`;
	return `Every ${n} ${many}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * A schedule inside a sentence: `1m` → "every minute", `5m` → "every 5 minutes", `1h` → "every hour", `0 3 * * *` →
 * "every day at 03:00", `0 8 * * 1` → "every Monday at 08:00"; another cron expression as it is; none → "on demand".
 */
export function schedulePhrase(schedule: string | null | undefined): string {
	const text = schedule?.trim();
	if (!text) return "on demand";
	const simple = /^(\d+)\s*([smhd])$/.exec(text);
	if (simple) {
		const n = Number(simple[1]);
		const unit = { s: "second", m: "minute", h: "hour", d: "day" }[simple[2]!]!;
		return n === 1 ? `every ${unit}` : `every ${n} ${unit}s`;
	}
	const cron = /^(\d{1,2}) (\d{1,2}) \* \* (\*|[0-7])$/.exec(text);
	if (cron) return `every ${cron[3] === "*" ? "day" : WEEKDAYS[Number(cron[3])]} at ${cron[2]!.padStart(2, "0")}:${cron[1]!.padStart(2, "0")}`;
	return `on ${text}`;
}

/** The schedules the editor offers; anything else (a cron expression) can be typed. */
export const SCHEDULES: { value: string; label: string }[] = [
	{ value: "", label: "On demand" },
	{ value: "1m", label: "Every 1 min" },
	{ value: "5m", label: "Every 5 min" },
	{ value: "15m", label: "Every 15 min" },
	{ value: "30m", label: "Every 30 min" },
	{ value: "1h", label: "Every hour" },
	{ value: "1d", label: "Every day" },
];

/** 212 → "212 ms", 1104 → "1.1 s", 252000 → "4 min 12 s". */
export function durationText(ms: number | null | undefined): string {
	if (ms === null || ms === undefined) return "None";
	if (ms < 1000) return `${Math.round(ms)} ms`;
	if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
	const minutes = Math.floor(ms / 60_000);
	const seconds = Math.round((ms % 60_000) / 1000);
	if (minutes < 60) return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A step's request line as the step list and the block draw it: the path without the host when it is templated. */
export function stepTarget(url: string): string {
	return url.replace(/^\{\{\s*env\.[A-Za-z0-9_]+\s*\}\}/, "").replace(/^https?:\/\/[^/]+/, "") || url;
}

/** What a cron monitor's schedule line says. */
export function cronLine(monitor: Pick<CronMonitor, "schedule" | "timezone" | "graceSeconds">): string {
	const grace = monitor.graceSeconds >= 60 ? `${Math.round(monitor.graceSeconds / 60)} min` : `${monitor.graceSeconds} s`;
	return `${scheduleLabel(monitor.schedule)}${monitor.timezone && monitor.timezone !== "UTC" ? ` ${monitor.timezone}` : ""}, grace ${grace}`;
}

/** A tone for one bar of a history strip (a run or an execution). */
export function barTone(status: string): "ok" | "warn" | "danger" | "neutral" | "info" {
	if (status === "passed" || status === "succeeded" || status === "healthy") return "ok";
	if (status === "inconclusive" || status === "late") return "warn";
	if (status === "running") return "info";
	if (status === "failed" || status === "timeout" || status === "error" || status === "stuck") return "danger";
	return "neutral";
}

/** A status page: published or a draft. */
export const pageStatus = (published: boolean): StatusWord => (published ? { label: "Published", tone: "ok" } : { label: "Draft", tone: "neutral" });

const MAINTENANCE: Record<"scheduled" | "in_progress" | "completed", StatusWord> = {
	scheduled: { label: "Scheduled", tone: "neutral" },
	in_progress: { label: "In progress", tone: "info" },
	completed: { label: "Completed", tone: "ok" },
};

export const maintenanceStatus = (state: keyof typeof MAINTENANCE): StatusWord => MAINTENANCE[state];

/** `n thing` / `n things`. */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** An ISO time as a `datetime-local` value, in the browser's time zone. */
export function toLocalInput(iso: string | null | undefined): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A `datetime-local` value (the browser's time zone) as an ISO time; empty or invalid → null. */
export function fromLocalInput(value: string): string | null {
	if (!value) return null;
	const d = new Date(value);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** `9 Oct, 14:05`, in the browser's time zone. */
export const shortDateTime = (iso: string): string => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
