/**
 * One run with what its source keeps (W43): an agent turn's tool calls, an automation's steps and their logs, a
 * remote run's log and artifacts, a test run's commands and failures, and the moves of its chat. The API reads only
 * its own rows here (the remote log is the copy Yard keeps); files stay on the runner.
 */
import type { RunDetail, RunStep } from "@yard/shared/contract";
import { toolStep } from "@yard/shared/chat";
import { normalizeChatMeta } from "@yard/shared/normalize";
import { and, asc, desc, eq, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { actionRun, actionStepResult } from "../../db/schema/actions.ts";
import { chatMessage } from "../../db/schema/agent.ts";
import { item } from "../../db/schema/item.ts";
import { machine } from "../../db/schema/machine.ts";
import { remoteRun, runMove } from "../../db/schema/remote.ts";
import type { run } from "../../db/schema/runs.ts";
import { testRun } from "../../db/schema/tests.ts";
import { ensureObject } from "../objects.ts";
import { runDtos } from "./query.ts";

type Row = typeof run.$inferSelect;
const LOG_LINES = 400;

const tail = (text: string | null | undefined, n = LOG_LINES) => {
	const all = (text ?? "").split("\n");
	if (all.length && all[all.length - 1] === "") all.pop();
	return { lines: all.slice(-n), total: all.length };
};

const step = (s: Partial<RunStep> & Pick<RunStep, "id" | "label" | "kind" | "status">): RunStep => ({ startedAt: null, durationMs: null, detail: null, added: null, removed: null, log: [], ...s });

const ACTION_STATUS: Record<string, RunStep["status"]> = { pending: "pending", running: "running", waiting: "running", passed: "done", failed: "failed", skipped: "skipped", not_run: "skipped" };

export async function runDetail(db: Db, row: Row): Promise<RunDetail> {
	const out: RunDetail = { run: (await runDtos(db, [row]))[0]!, chatId: null, containerId: null, objectId: null, machineName: null, command: null, steps: [], log: { lines: [], total: 0 }, artifacts: [], failures: [], moves: [] };
	if (row.machineId) out.machineName = (await db.select({ name: machine.name, displayName: machine.displayName }).from(machine).where(eq(machine.id, row.machineId)).then((r) => (r[0] ? (r[0].displayName ?? r[0].name) : null))) ?? null;
	// Its comments hang on its object, made the first time the page is opened.
	if (row.projectId) out.objectId = await ensureObject(db, { kind: "run", refId: row.id, orgId: row.orgId, projectId: row.projectId, title: `Run #${row.number} ${row.title}` });
	if (row.itemId) out.containerId = (await db.select({ c: item.containerId }).from(item).where(eq(item.id, row.itemId)))[0]?.c ?? null;

	if (row.sourceTable === "chat_turn") {
		const [chatId, turnId] = row.sourceId.split(":") as [string, string | undefined];
		out.chatId = chatId;
		const messages = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(40);
		const mine = messages.filter((m) => (m.meta as { turnId?: string }).turnId === turnId);
		for (const m of mine.reverse()) {
			const meta = normalizeChatMeta<{ activity?: unknown[] }>(m.meta);
			for (const a of (meta.activity ?? []) as Parameters<typeof toolStep>[0][]) {
				if (!a || typeof a !== "object" || typeof a.label !== "string") continue;
				const s = toolStep({ ...a, id: String(a.id ?? out.steps.length), done: a.done !== false });
				out.steps.push(step({ id: s.id, label: s.label, kind: s.kind, status: s.status, detail: s.detail, added: s.added, removed: s.removed }));
			}
		}
		const moves = await db.select().from(runMove).where(or(eq(runMove.runId, row.id), and(eq(runMove.chatId, chatId), turnId ? eq(runMove.turnId, turnId) : eq(runMove.chatId, chatId)))).orderBy(asc(runMove.createdAt));
		out.moves = moves.map((m) => ({ id: m.id, fromName: m.fromName, toName: m.toName, state: m.state, reason: m.reason, at: m.createdAt.toISOString() }));
	} else if (row.sourceTable === "remote_run") {
		const [rr] = await db.select().from(remoteRun).where(eq(remoteRun.id, row.sourceId));
		if (rr) {
			out.containerId = rr.containerId;
			out.command = rr.command;
			out.machineName ??= rr.runnerName;
			const log = tail(rr.log);
			out.log = { lines: log.lines, total: Math.max(rr.logLines, log.total) };
			out.artifacts = [...(rr.artifacts ?? []).map((a) => ({ path: a.path, size: a.size, kind: "file" as const })), ...(rr.screenshots ?? []).map((p) => ({ path: p, size: null, kind: "screenshot" as const }))];
			out.steps.push(step({ id: rr.id, label: rr.command, kind: "command", status: rr.state === "passed" ? "done" : rr.state === "running" || rr.state === "queued" ? "running" : rr.state === "cancelled" ? "skipped" : "failed", startedAt: rr.createdAt.toISOString(), durationMs: rr.finishedAt ? rr.finishedAt.getTime() - rr.createdAt.getTime() : null, detail: rr.error ?? (rr.exitCode != null ? `Exit ${rr.exitCode}` : null) }));
		}
	} else if (row.sourceTable === "action_run") {
		const [ar] = await db.select({ id: actionRun.id }).from(actionRun).where(eq(actionRun.id, row.sourceId));
		if (ar) {
			const steps = await db.select().from(actionStepResult).where(eq(actionStepResult.runId, ar.id)).orderBy(asc(actionStepResult.index));
			const all: string[] = [];
			for (const s of steps) {
				const log = s.events.map((e) => `${e.at.slice(11, 19)} ${e.text}`);
				const own = tail(s.log, 200).lines;
				out.steps.push(step({ id: s.stepId, label: s.stepId, kind: "step", status: ACTION_STATUS[s.status] ?? "pending", startedAt: s.startedAt?.toISOString() ?? null, durationMs: s.durationMs, detail: s.summary ?? (s.exitCode != null && s.exitCode !== 0 ? `Exit ${s.exitCode}` : null), log: [...log, ...own] }));
				all.push(...own.map((l) => `[${s.stepId}] ${l}`));
				out.artifacts.push(...s.outputs.map((o) => ({ path: o.path, size: o.bytes, kind: "file" as const })));
			}
			out.log = { lines: all.slice(-LOG_LINES), total: all.length };
		}
	} else if (row.sourceTable === "test_run") {
		const [tr] = await db.select().from(testRun).where(eq(testRun.id, row.sourceId));
		if (tr) {
			out.containerId = tr.containerId;
			out.failures = tr.failures.map((f) => ({ file: f.file, name: f.name }));
			out.steps = tr.perCommand.map((c, i) => step({ id: `${tr.id}:${i}`, label: c.name, kind: "command", status: c.ok && c.count === 0 ? "done" : "failed", detail: c.ok ? (c.count ? `${c.count} failing` : "Passed") : (c.why ?? (c.oomKilled ? "Out of memory" : "No result")) }));
		}
	}
	return out;
}
