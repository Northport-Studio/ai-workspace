/**
 * Failure diagnoses and their fixes (W42). The API diagnoses a failed run by rule (machine offline, box out of memory,
 * usage limit, tests failing on the base branch, out of time) and offers fixes; `RunFixes` applies one through
 * `POST /v1/runs/{id}/fix`. Asking the agent for more ("Explain", "Summarise this week") only builds the question:
 * the host puts it in Ask and the person sends it, so no model runs without their click.
 */
import type { Run, RunDiagnosis, RunFixBody, RunFixResult } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { formatDuration, plural } from "@yard/shared";
import { KIND_LABEL } from "./kpis.ts";
import type { RunApi } from "./runs-api.ts";

export type FixKind = RunFixBody["kind"];
export type Fix = RunDiagnosis["fixes"][number];

const WEEK_MS = 7 * 24 * 60 * 60_000;

/** What a fix says it did, as a toast. */
export function fixMessage(fix: Fix, result: RunFixResult | null, machine: string | null): string {
	if (result?.message) return result.message;
	if (fix.kind === "wake") return machine ? `Waking ${machine}` : "Waking the box";
	if (fix.kind === "retry_on") return machine ? `Retrying on ${machine}` : "Retrying on another machine";
	return "Retrying";
}

/** The question "Explain" puts in Ask: the run, what failed and what the rules found. */
export function explainText(run: Run, label: string): string {
	const d = run.diagnosis;
	const tests = run.testsFailed ? ` ${plural(run.testsFailed, "test")} failed.` : "";
	return [`Why did ${label} fail ("${run.title}", ${KIND_LABEL[run.kind].toLowerCase()})?${tests}`, d ? `Yard's diagnosis: ${d.text}` : null, "What should I do next?"].filter(Boolean).join("\n\n");
}

/** The week's runs in numbers, for "Summarise this week". */
export interface WeekAggregate {
	total: number;
	failed: number;
	succeeded: number;
	byKind: { kind: Run["kind"]; total: number; failed: number }[];
	causes: { cause: string; count: number }[];
	medianMs: number | null;
	slowest: { label: string; ms: number }[];
	failedRuns: string[];
}

export function weekAggregate(runs: readonly Run[], now: Date): WeekAggregate {
	const since = now.getTime() - WEEK_MS;
	const week = runs.filter((r) => Date.parse(r.startedAt ?? r.queuedAt ?? "") >= since);
	const kinds = new Map<Run["kind"], { total: number; failed: number }>();
	const causes = new Map<string, number>();
	for (const r of week) {
		const k = kinds.get(r.kind) ?? { total: 0, failed: 0 };
		k.total++;
		if (r.status === "failed") k.failed++;
		kinds.set(r.kind, k);
		if (r.diagnosis) causes.set(r.diagnosis.cause, (causes.get(r.diagnosis.cause) ?? 0) + 1);
	}
	const durations = week.map((r) => r.durationMs).filter((d): d is number => d != null).sort((a, b) => a - b);
	const medianMs = durations.length ? durations[Math.floor(durations.length / 2)]! : null;
	const slowest = week
		.filter((r) => r.durationMs != null)
		.sort((a, b) => b.durationMs! - a.durationMs!)
		.slice(0, 3)
		.map((r) => ({ label: `#${r.number} ${r.title}`, ms: r.durationMs! }));
	const failed = week.filter((r) => r.status === "failed");
	return {
		total: week.length,
		failed: failed.length,
		succeeded: week.filter((r) => r.status === "succeeded").length,
		byKind: [...kinds].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => b.total - a.total),
		causes: [...causes].map(([cause, count]) => ({ cause, count })).sort((a, b) => b.count - a.count),
		medianMs,
		slowest,
		failedRuns: failed.slice(0, 10).map((r) => `#${r.number} ${r.title}${r.diagnosis ? `: ${r.diagnosis.text}` : ""}`),
	};
}

/** The question "Summarise this week" puts in Ask, with the week in numbers. */
export function weekSummaryText(w: WeekAggregate, scope: string): string {
	if (!w.total) return `Summarise this week's runs in ${scope}: there were none in the last 7 days.`;
	const lines = [
		`Summarise this week's runs in ${scope} for me: what went well, what failed and why, and what to fix first.`,
		"",
		`Last 7 days: ${plural(w.total, "run")}, ${w.succeeded} succeeded, ${w.failed} failed${w.medianMs != null ? `, median ${formatDuration(w.medianMs)}` : ""}.`,
		`By kind: ${w.byKind.map((k) => `${KIND_LABEL[k.kind]} ${k.total}${k.failed ? ` (${k.failed} failed)` : ""}`).join(", ")}.`,
	];
	if (w.causes.length) lines.push(`Diagnosed causes: ${w.causes.map((c) => `${c.cause} ×${c.count}`).join(", ")}.`);
	if (w.slowest.length) lines.push(`Slowest: ${w.slowest.map((s) => `${s.label} (${formatDuration(s.ms)})`).join("; ")}.`);
	if (w.failedRuns.length) lines.push("", "Failed runs:", ...w.failedRuns.map((f) => `- ${f}`));
	return lines.join("\n");
}

/** Applies a diagnosis's fixes, one at a time per run. */
export class RunFixes {
	/** Run id → the fix being applied. */
	busy = $state.raw<Record<string, FixKind>>({});
	error = $state<string | null>(null);

	constructor(private readonly http: RunApi) {}

	busyOf(runId: string): FixKind | null {
		return this.busy[runId] ?? null;
	}

	/** Applies the fix; returns what it started, or null when it failed (`error` says why). */
	async apply(runId: string, fix: Fix): Promise<RunFixResult | null> {
		if (this.busy[runId]) return null;
		this.busy = { ...this.busy, [runId]: fix.kind };
		try {
			const result = await this.http.fix(runId, { kind: fix.kind, ...(fix.machineId ? { machineId: fix.machineId } : {}) });
			this.error = null;
			return result;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			const { [runId]: _, ...rest } = this.busy;
			this.busy = rest;
		}
	}
}
