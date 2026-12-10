/**
 * A flow's page: its recent runs (the strip and the list under it) and the one run picked in the strip, whose steps
 * and failing response the page shows. With none picked it is the last run. Runs are read again when a new one
 * finishes (the flow's `lastRun` moves on).
 */
import type { FlowRunSummary, StepResult } from "@yard/shared/contract";
import type { HistoryBar } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { plural } from "@yard/shared";
import { barTone, durationText, runStatus } from "@yard/web/lib/monitors/format.ts";
import { sinceText } from "./checks.svelte.ts";

/** How many runs the strip holds. */
export const STRIP = 30;

/** The time of a run as the page says it: "9:57" today, "9 Oct, 14:05" before. */
export const runTime = (iso: string, now = Date.now()): string => sinceText(iso, now);

/** One run of the "Recent runs" list in words: why it failed, or that every step passed. */
export function runLine(run: Pick<FlowRunSummary, "status" | "failedStep" | "reason">, steps: number): string {
	if (run.status === "passed") return steps === 1 ? "The step passed" : `All ${steps} steps passed`;
	if (run.status === "running") return "Under way";
	if (run.failedStep !== null) return `Step ${run.failedStep + 1} ${run.status === "timeout" ? "timed out" : "failed"}`;
	if (run.reason) return run.reason.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
	return runStatus(run.status).label;
}

/** "21 passed" and "6 failed, the last 5 in a row" under the strip. */
export function runCounts(runs: readonly Pick<FlowRunSummary, "status">[]): { passed: number; failed: string | null } {
	const failedRun = (status: string) => status === "failed" || status === "timeout" || status === "error";
	const passed = runs.filter((run) => run.status === "passed").length;
	const failed = runs.filter((run) => failedRun(run.status)).length;
	let streak = 0;
	for (let i = runs.length - 1; i >= 0 && failedRun(runs[i]!.status); i--) streak++;
	if (!failed) return { passed, failed: null };
	return { passed, failed: `${failed} failed${streak > 1 ? `, the last ${streak} in a row` : ""}` };
}

export class FlowRunsState {
	/** Oldest first. Null while they are read. */
	runs = $state.raw<FlowRunSummary[] | null>(null);
	/** The run picked in the strip; null: the last one. */
	pickedId = $state<string | null>(null);
	/** The picked run's steps, once read (the last run's come from the store). */
	pickedSteps = $state.raw<StepResult[] | null>(null);
	#key = "";

	constructor(readonly flowId: string) {}

	/** Reads the runs again when the flow's last run is another one (what an `$effect` calls). */
	async load(lastRunId: string | null): Promise<void> {
		const key = `${this.flowId}:${lastRunId ?? ""}`;
		if (key === this.#key) return;
		this.#key = key;
		try {
			const { runs } = await unwrap(api.GET("/v1/monitors/flows/{id}/runs", { params: { path: { id: this.flowId }, query: { limit: STRIP } } }));
			if (this.#key !== key) return;
			// The API answers newest first; the strip reads left to right in time.
			this.runs = [...(runs as FlowRunSummary[])].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
		} catch {
			if (this.#key === key) this.runs = this.runs ?? [];
		}
	}

	get picked(): FlowRunSummary | null {
		const runs = this.runs ?? [];
		return runs.find((run) => run.id === this.pickedId) ?? runs.at(-1) ?? null;
	}

	/** The strip's bars, each named for its tooltip and for assistive technology. */
	get bars(): HistoryBar[] {
		return (this.runs ?? []).map((run, i) => ({ tone: barTone(run.status), label: `Run ${i + 1}, ${runTime(run.startedAt)}, ${runStatus(run.status).label.toLowerCase()}${run.durationMs !== null ? `, ${durationText(run.durationMs)}` : ""}` }));
	}

	get summary(): string {
		const runs = this.runs ?? [];
		return `Last ${plural(runs.length, "run")}`;
	}

	/** Picks a run of the strip and reads its steps; the last run is the store's. */
	async pick(index: number): Promise<void> {
		const run = this.runs?.[index];
		if (!run) return;
		const last = index === (this.runs?.length ?? 0) - 1;
		this.pickedId = last ? null : run.id;
		this.pickedSteps = null;
		if (last) return;
		try {
			const detail = await unwrap(api.GET("/v1/monitors/runs/{id}", { params: { path: { id: run.id } } }));
			if (this.pickedId === run.id) this.pickedSteps = detail.steps as StepResult[];
		} catch {
			// The steps section says they could not be read.
			if (this.pickedId === run.id) this.pickedSteps = [];
		}
	}
}
