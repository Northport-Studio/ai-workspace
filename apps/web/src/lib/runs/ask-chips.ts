/**
 * What Ask is "Looking at" on the runs pages (W39, docs/architecture.md "Ask context"): a run's page registers the
 * run under `runs.detail`, the overview the runs it calls out (its alerts) under `runs.overview`.
 */
import type { Run } from "@yard/shared/contract";
import type { AskChip } from "#lib/ask/ask-context.svelte.ts";

export const RUNS_DETAIL_ASK = "runs.detail";
export const RUNS_OVERVIEW_ASK = "runs.overview";

export function runAskChip(run: Pick<Run, "id" | "number" | "title">, projectKey: string | null = null): AskChip {
	return { ref: `run:${run.id}`, label: run.title, id: `${projectKey ? `${projectKey} ` : ""}#${run.number}`, icon: "play" };
}

export function runsAskChips(runs: readonly Pick<Run, "id" | "number" | "title">[]): AskChip[] {
	return runs.map((r) => runAskChip(r));
}
