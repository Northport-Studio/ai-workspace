/**
 * Where a run goes (plan D, DM35). The rules are pure (`decideRunsOn`, `afterWake`, `runLimit`); `runsOnFor` loads
 * what they read: the org's `run_default` and `wake_offline_boxes`, the project's `[runs]` settings (the parsed copy of
 * `yard.toml` on `project.runs`, never the file: the API reads no project files) and the machines the project may run
 * on, with whether each is online.
 *
 * - A machine picked for the run wins; else for tests `[runs.tests] on`; else `[runs] default`; else the org's default.
 * - `own_machine` is the project's home machine; `remote_box` is a box the project may use, online first.
 * - A sleeping box is woken when the org allows it (`wake_offline_boxes`); if it is not up within 5 minutes the run
 *   goes to the fallback (`[runs] fallback`, else the home machine).
 * - An offline target that cannot be woken goes to the fallback straight away.
 * - A run over `[runs] max_minutes` is stopped with "Over run-minutes".
 */
import type { ProjectRunSettings, RunTarget } from "@yard/shared/contract";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { machine, org, project, workspaceRunner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/** How long a woken box has before the run goes to the fallback. */
export const WAKE_FALLBACK_MS = 5 * 60_000;
/** What a run stopped at its project's `max_minutes` says. */
export const OVER_RUN_MINUTES = "Over run-minutes";

export interface RunMachine {
	id: string;
	/** What people call it (`display_name`, else `name`); `[runs] default = "studio-mac"` names it so. */
	name: string;
	kind: "computer" | "box" | "phone";
	online: boolean;
}

export interface RunsOnInput {
	org: { runDefault: "own_machine" | "remote_box"; wakeOfflineBoxes: boolean };
	runs: ProjectRunSettings | null;
	/** The project's home machine. */
	homeId: string | null;
	/** The machines the project may run on, its home included. */
	machines: RunMachine[];
	/** A machine picked for this run (an id or a name). */
	picked?: string | null;
	tests?: boolean;
	now?: Date;
}

export type RunsOnDecision =
	| { kind: "run"; machineId: string; why: "picked" | "tests" | "project" | "org" | "fallback" }
	| { kind: "wake"; machineId: string; fallbackAt: Date; fallback: RunsOnDecision }
	| { kind: "none"; reason: string };

const byRef = (machines: RunMachine[], ref: string) => machines.find((m) => m.id === ref) ?? machines.find((m) => m.name === ref);

/** The machine a target names, online or not; null when it names none the project may use. */
function resolve(input: RunsOnInput, target: RunTarget): RunMachine | null {
	if (target === "own_machine") return input.machines.find((m) => m.id === input.homeId) ?? null;
	if (target === "remote_box") {
		const boxes = input.machines.filter((m) => m.kind === "box");
		return boxes.find((m) => m.online) ?? boxes[0] ?? null;
	}
	return byRef(input.machines, target) ?? null;
}

/** Where the run goes when its target is not available: `[runs] fallback`, else the home machine; never woken. */
function fallbackOf(input: RunsOnInput, failed: RunMachine | null): RunsOnDecision {
	const target = input.runs?.fallback ?? "own_machine";
	const found = resolve(input, target);
	if (found && found.online && found.id !== failed?.id) return { kind: "run", machineId: found.id, why: "fallback" };
	const what = failed ? `${failed.name} is offline` : `no machine matches ${JSON.stringify(input.picked ?? target)}`;
	return { kind: "none", reason: found ? `${what}, and so is ${found.name}, its fallback.` : `${what}, and there is no fallback machine.` };
}

export function decideRunsOn(input: RunsOnInput): RunsOnDecision {
	const now = input.now ?? new Date();
	const [target, why]: [RunTarget, "picked" | "tests" | "project" | "org"] = input.picked
		? [input.picked, "picked"]
		: input.tests && input.runs?.tests?.on
			? [input.runs.tests.on, "tests"]
			: input.runs?.default
				? [input.runs.default, "project"]
				: [input.org.runDefault, "org"];
	const found = resolve(input, target);
	if (found?.online) return { kind: "run", machineId: found.id, why };
	if (found && found.kind === "box" && input.org.wakeOfflineBoxes) return { kind: "wake", machineId: found.id, fallbackAt: new Date(now.getTime() + WAKE_FALLBACK_MS), fallback: fallbackOf(input, found) };
	return fallbackOf(input, found);
}

/** A woken box's run, later: on the box once it is up, on the fallback once 5 minutes passed, else still waiting. */
export function afterWake(decision: Extract<RunsOnDecision, { kind: "wake" }>, boxOnline: boolean, now = new Date()): RunsOnDecision {
	if (boxOnline) return { kind: "run", machineId: decision.machineId, why: "project" };
	return now >= decision.fallbackAt ? decision.fallback : decision;
}

/** A run's time limit: what was asked (or the default), at most the project's `max_minutes`; `capped` when that limit is what stops it. */
export function runLimit(runs: ProjectRunSettings | null, asked: number | undefined, fallbackMinutes: number): { minutes: number; capped: boolean } {
	const wanted = asked ?? fallbackMinutes;
	const max = runs?.maxMinutes;
	return max !== undefined && max <= wanted ? { minutes: max, capped: true } : { minutes: wanted, capped: false };
}

/** Whether a run that started then is over its project's `max_minutes` now. */
export const overRunMinutes = (startedAt: Date, runs: ProjectRunSettings | null, now = new Date()): boolean => runs?.maxMinutes !== undefined && now.getTime() - startedAt.getTime() >= runs.maxMinutes * 60_000;

/** What `decideRunsOn` reads, for a project: its org's settings, its `[runs]`, and the machines it may use. */
export async function runsOnFor(deps: Pick<AppDeps, "db" | "links">, projectId: string, extra: Pick<RunsOnInput, "picked" | "tests" | "now"> = {}): Promise<RunsOnInput> {
	const { db, links } = deps;
	const [row] = await db.select({ runs: project.runs, homeId: project.runnerId, runDefault: org.runDefault, wakeOfflineBoxes: org.wakeOfflineBoxes }).from(project).innerJoin(org, eq(org.id, project.orgId)).where(eq(project.id, projectId));
	if (!row) throw new Error(`no project ${projectId}`);
	const allowed = await db
		.select({ id: workspaceRunner.runnerId })
		.from(workspaceRunner)
		.where(and(eq(workspaceRunner.workspaceId, projectId), isNull(workspaceRunner.containerId)));
	const ids = [...new Set([...(row.homeId ? [row.homeId] : []), ...allowed.map((a) => a.id)])];
	const rows = ids.length ? await db.select({ id: machine.id, name: machine.name, displayName: machine.displayName, kind: machine.kind }).from(machine).where(inArray(machine.id, ids)) : [];
	return {
		org: { runDefault: row.runDefault, wakeOfflineBoxes: row.wakeOfflineBoxes },
		runs: row.runs ?? null,
		homeId: row.homeId,
		machines: rows.map((m) => ({ id: m.id, name: m.displayName ?? m.name, kind: m.kind ?? "computer", online: links.isOnline(m.id) })),
		...extra,
	};
}
