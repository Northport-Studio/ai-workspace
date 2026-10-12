/** The line a repo block shows about its repository's test baseline. Plain logic, so it can be tested on its own. */
import type { TestBaselineView, TestRun } from "@yard/shared/contract";
import { hasCounts, testRunCount } from "@yard/shared/tests";

/** A baseline's running commands in a few words: "e2e: 42 of 118, 2 failed"; a command without counts is only named. */
export function baselineProgress(runs: TestRun[]): string {
	return runs
		.filter((run) => run.state === "running")
		.map((run) => (hasCounts(run) ? `${run.label}: ${testRunCount(run)}${run.failed ? `, ${run.failed} failed` : ""}` : `${run.label} running`))
		.join("; ");
}

/**
 * The line a repo block shows: `Baseline a1b2c3d, 2h old, 14 failing`, while one is taken the command that runs and
 * its counts (`Taking test baseline at a1b2c3d, e2e: 42 of 118`), or why there is none.
 */
export function baselineLine(view: TestBaselineView | undefined, now: number): { text: string; tone: "plain" | "warn" | "busy" } | null {
	const b = view?.baseline;
	if (!view || !view.configured) return null;
	if (!b) return { text: "No test baseline yet", tone: "plain" };
	const sha = b.sha.slice(0, 7);
	if (b.status === "running") {
		const far = baselineProgress(view.progress ?? []);
		return { text: far ? `Taking test baseline at ${sha}, ${far}` : `Taking test baseline at ${sha}…`, tone: "busy" };
	}
	if (b.status === "failed") return { text: `No test baseline at ${sha}: ${b.error ?? "it failed"}`, tone: "warn" };
	const s = Math.max(0, Math.round((now - Date.parse(b.finishedAt ?? b.startedAt)) / 1000));
	const age = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m old` : s < 86_400 ? `${Math.floor(s / 3600)}h old` : `${Math.floor(s / 86_400)}d old`;
	return { text: `Baseline ${sha}, ${age}, ${b.failures.length} failing${b.stale ? ", stale" : ""}`, tone: b.stale ? "warn" : "plain" };
}

/**
 * What "Refresh test baseline" in a repo block's menu says on its right: how old the baseline is and, when tests
 * fail on the branch, how many (`2h old · 3 failing`, in the warn tone); `running` while one is taken. Null without a
 * test config.
 */
export function baselineHint(view: TestBaselineView | undefined, now: number): { text: string; tone: "plain" | "warn" } | null {
	const b = view?.baseline;
	if (!view || !view.configured) return null;
	if (!b) return { text: "none yet", tone: "plain" };
	if (b.status === "running") return { text: "running", tone: "plain" };
	if (b.status === "failed") return { text: "failed", tone: "warn" };
	const s = Math.max(0, Math.round((now - Date.parse(b.finishedAt ?? b.startedAt)) / 1000));
	const age = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m old` : s < 86_400 ? `${Math.floor(s / 3600)}h old` : `${Math.floor(s / 86_400)}d old`;
	const failing = b.failures.length;
	return { text: failing ? `${age} · ${failing} failing` : b.stale ? `${age}, stale` : age, tone: failing || b.stale ? "warn" : "plain" };
}
