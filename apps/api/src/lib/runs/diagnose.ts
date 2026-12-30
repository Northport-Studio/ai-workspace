/**
 * Why a run failed and what would fix it (W42). Rules first, from what Yard already knows: the machine it ran on is
 * offline, the box ended a process at its memory limit (`box_oom_kill`), the agent account hit its usage limit, the
 * failing tests fail on the base branch too (`criterion_block`), or the run went over its time. No model is asked
 * here: an agent's explanation is drafted only when a person clicks Explain, on their own account (the web's Ask).
 *
 * `diagnose` is pure; `diagnosisFacts` reads what it needs; `diagnoseRun` writes the result on the run row when a run
 * fails (`reportRun`).
 */
import { and, desc, eq, gte, isNull, lte, or, gt } from "drizzle-orm";
import type { AppDeps } from "../../deps.ts";
import { agentUsageLimit, boxOomKill, chatMessage } from "../../db/schema/agent.ts";
import { item } from "../../db/schema/item.ts";
import { remoteRun } from "../../db/schema/remote.ts";
import { run, type RunDiagnosisRow } from "../../db/schema/runs.ts";
import { criterionBlock } from "../../db/schema/tests.ts";
import { OVER_RUN_MINUTES, runsOnFor, type RunMachine } from "../runs-on.ts";

export type RunCause = "machine_offline" | "box_oom" | "usage_limit" | "fails_on_base" | "timeout";

export interface DiagnosisFacts {
	/** The machine it ran on, when known. */
	machine: RunMachine | null;
	/** Other machines the project may run on that are online now. */
	others: RunMachine[];
	/** The org wakes sleeping boxes. */
	canWake: boolean;
	/** A process the box's memory limit ended while the run went. */
	oom: { command: string | null; peakBytes: number | null; limitBytes: number | null } | null;
	/** The agent account's usage limit, when one was hit while it ran. */
	usageLimit: { resetsAt: Date | null } | null;
	/** Criteria whose failures the base branch has too. */
	failsOnBase: { criterion: string; failures: number }[];
	/** The run was stopped at its time limit (`max_minutes`, "Over run-minutes", a timeout error). */
	timedOut: boolean;
	/** The source's own error code (`runner_offline`, `usage_limit`, …), when it gave one. */
	errorCode: string | null;
}

const NO_FACTS: DiagnosisFacts = { machine: null, others: [], canWake: false, oom: null, usageLimit: null, failsOnBase: [], timedOut: false, errorCode: null };

const mb = (bytes: number | null) => (bytes == null ? null : `${Math.round(bytes / 1_048_576)} MB`);
const when = (d: Date) => d.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";

/** The first rule that explains the failure; null when none does (the run's logs say). */
export function diagnose(f: Partial<DiagnosisFacts>): RunDiagnosisRow | null {
	const facts = { ...NO_FACTS, ...f };
	const { machine, others } = facts;
	const offline = (machine && !machine.online) || facts.errorCode === "runner_offline";
	if (offline) {
		const name = machine?.name ?? "The machine";
		const fixes: RunDiagnosisRow["fixes"] = [];
		if (machine && machine.kind === "box" && facts.canWake) fixes.push({ kind: "wake", machineId: machine.id });
		const other = others.find((m) => m.online && m.id !== machine?.id);
		if (other) fixes.push({ kind: "retry_on", machineId: other.id });
		const tail = other ? ` ${other.name} is online.` : fixes.length ? "" : " Start it, then retry.";
		return { v: 1, cause: "machine_offline", text: `${name} went offline while it ran.${tail}`, fixes };
	}
	if (facts.oom) {
		const peak = mb(facts.oom.peakBytes);
		const limit = mb(facts.oom.limitBytes);
		const what = facts.oom.command ? `\`${facts.oom.command.slice(0, 80)}\`` : "A process";
		const size = peak && limit ? ` (${peak} of ${limit})` : limit ? ` (limit ${limit})` : "";
		const other = others.find((m) => m.online && m.id !== machine?.id);
		return { v: 1, cause: "box_oom", text: `${what} ran out of memory in the box${size}.`, fixes: [...(other ? [{ kind: "retry_on" as const, machineId: other.id }] : []), { kind: "retry" }] };
	}
	if (facts.usageLimit || facts.errorCode === "usage_limit") {
		const at = facts.usageLimit?.resetsAt;
		return { v: 1, cause: "usage_limit", text: at ? `The agent account hit its usage limit. It comes back ${when(at)}.` : "The agent account hit its usage limit.", fixes: [{ kind: "retry" }] };
	}
	if (facts.failsOnBase.length) {
		const n = facts.failsOnBase.reduce((s, b) => s + b.failures, 0);
		const first = facts.failsOnBase[0]!.criterion;
		return { v: 1, cause: "fails_on_base", text: `${n || "These"} failing test${n === 1 ? "" : "s"} fail on the base branch too ("${first.slice(0, 80)}"). This change did not break them.`, fixes: [{ kind: "retry" }] };
	}
	if (facts.timedOut) return { v: 1, cause: "timeout", text: "It went over its time limit and was stopped.", fixes: [{ kind: "retry" }] };
	return null;
}

type Row = typeof run.$inferSelect;
type Deps = Pick<AppDeps, "db"> & Partial<Pick<AppDeps, "links">>;

/** What `diagnose` reads about one ended run. */
export async function diagnosisFacts(deps: Deps, row: Row): Promise<DiagnosisFacts> {
	const { db } = deps;
	const from = row.startedAt ?? row.queuedAt ?? row.createdAt;
	const to = new Date((row.endedAt ?? new Date()).getTime() + 60_000);
	const facts: DiagnosisFacts = { ...NO_FACTS };

	if (row.projectId && deps.links) {
		const input = await runsOnFor({ db, links: deps.links }, row.projectId).catch(() => null);
		if (input) {
			const id = row.machineId ?? input.homeId;
			facts.machine = input.machines.find((m) => m.id === id) ?? null;
			facts.others = input.machines.filter((m) => m.online && m.id !== id && m.kind !== "phone");
			facts.canWake = input.org.wakeOfflineBoxes;
		}
	}

	if (row.projectId) {
		const [oom] = await db
			.select({ command: boxOomKill.command, peakBytes: boxOomKill.peakBytes, limitBytes: boxOomKill.limitBytes })
			.from(boxOomKill)
			.where(and(eq(boxOomKill.workspaceId, row.projectId), gte(boxOomKill.at, from), lte(boxOomKill.at, to)))
			.orderBy(desc(boxOomKill.at))
			.limit(1);
		facts.oom = oom ?? null;
	}

	if (row.kind === "agent" && row.startedBy) {
		const [limit] = await db
			.select({ resetsAt: agentUsageLimit.resetsAt })
			.from(agentUsageLimit)
			.where(and(eq(agentUsageLimit.userId, row.startedBy), lte(agentUsageLimit.createdAt, to), or(isNull(agentUsageLimit.resetsAt), gt(agentUsageLimit.resetsAt, from))))
			.limit(1);
		facts.usageLimit = limit ?? null;
	}

	if ((row.kind === "test" || row.kind === "check") && row.itemId) {
		const [it] = await db.select({ containerId: item.containerId }).from(item).where(eq(item.id, row.itemId));
		if (it?.containerId) {
			const blocks = await db.select({ criterion: criterionBlock.criterion, failures: criterionBlock.failures }).from(criterionBlock).where(and(eq(criterionBlock.containerId, it.containerId), eq(criterionBlock.conflict, false)));
			facts.failsOnBase = blocks.map((b) => ({ criterion: b.criterion, failures: b.failures.length }));
		}
	}

	if (row.sourceTable === "remote_run") {
		const [rr] = await db.select({ error: remoteRun.error }).from(remoteRun).where(eq(remoteRun.id, row.sourceId));
		const err = rr?.error ?? "";
		facts.timedOut = err.includes(OVER_RUN_MINUTES) || /timed? ?out/i.test(err);
	} else if (row.sourceTable === "chat_turn") {
		const chatId = row.sourceId.split(":")[0]!;
		const [m] = await db
			.select({ meta: chatMessage.meta })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "agent"), gte(chatMessage.createdAt, from)))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		const error = (m?.meta as { error?: { code?: string; message?: string } | null } | undefined)?.error;
		facts.errorCode = error?.code ?? null;
		facts.timedOut = !!error?.message && (error.message.includes(OVER_RUN_MINUTES) || /timed? ?out/i.test(error.message));
	}
	return facts;
}

/** Diagnoses a failed run and keeps the result on its row; returns it. Never throws. */
export async function diagnoseRun(deps: Deps, row: Row): Promise<RunDiagnosisRow | null> {
	if (row.status !== "failed") return null;
	try {
		const found = diagnose(await diagnosisFacts(deps, row));
		if (found) await deps.db.update(run).set({ diagnosis: found }).where(eq(run.id, row.id));
		return found;
	} catch (err) {
		console.error(JSON.stringify({ tag: "run_diagnose_failed", runId: row.id, error: String(err) }));
		return null;
	}
}
