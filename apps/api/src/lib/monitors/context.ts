import { and, desc, eq, inArray } from "drizzle-orm";
import { cronMonitor, flow, flowRun, flowStepResult, insightBoard, insightCard, monitorEnvironment, monitorEnvVar } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

/**
 * What a selected monitor block tells the agent (chat context): a flow's steps and its last failed run's failing step,
 * a cron monitor's state, an environment's variable names (never a secret's value), an insight board's cards. Only
 * monitors of the chat's own workspace are described.
 */

export interface MonitorRef {
	type: "flow" | "cron" | "insight" | "environment";
	id: string;
	title: string;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

export async function describeMonitors(deps: Pick<AppDeps, "db">, workspaceId: string, refs: MonitorRef[]): Promise<{ title: string; path: string; text: string }[]> {
	const { db } = deps;
	const out: { title: string; path: string; text: string }[] = [];
	for (const ref of refs.slice(0, 10)) {
		if (ref.type === "flow") {
			const [row] = await db.select().from(flow).where(and(eq(flow.id, ref.id), eq(flow.workspaceId, workspaceId)));
			if (!row) continue;
			const lines = [`Flow ${row.name} (${row.id}), ${row.active && row.schedule ? `every ${row.schedule}` : "on demand"}${row.environmentId ? `, environment ${row.environmentId}` : ""}.`, "Steps:"];
			row.steps.forEach((s, i) => lines.push(`${i + 1}. ${s.method} ${s.url}${s.name ? ` — ${s.name}` : ""}${s.assertions.length ? ` (assertions: ${s.assertions.map((a) => a.type).join(", ")})` : ""}`));
			const [failed] = await db.select().from(flowRun).where(and(eq(flowRun.flowId, row.id), inArray(flowRun.status, ["failed", "timeout", "error"]))).orderBy(desc(flowRun.startedAt)).limit(1);
			if (failed) {
				lines.push(`Last failed run ${failed.id} (${failed.startedAt.toISOString()}): ${failed.status}${failed.failedStep !== null ? ` at step ${failed.failedStep + 1}` : ""}.`);
				if (failed.failedStep !== null) {
					const [step] = await db.select().from(flowStepResult).where(and(eq(flowStepResult.runId, failed.id), eq(flowStepResult.index, failed.failedStep)));
					const r = step?.result;
					if (r) {
						if (r.statusCode) lines.push(`HTTP ${r.statusCode} in ${r.responseTimeMs ?? "?"} ms`);
						if (r.error) lines.push(`Error: ${r.error}`);
						for (const a of r.assertionResults.filter((x) => !x.passed)) lines.push(`Failed assertion ${a.type}${a.target ? ` ${a.target}` : ""}: expected ${JSON.stringify(a.expected)}, got ${JSON.stringify(a.actual)}`);
						if (r.responseBody) lines.push(`Body: ${clip(r.responseBody, 1500)}`);
					}
				}
			}
			out.push({ title: `Flow ${row.name}`, path: `yard flow show ${row.id}`, text: lines.join("\n") });
		} else if (ref.type === "cron") {
			const [row] = await db.select().from(cronMonitor).where(and(eq(cronMonitor.id, ref.id), eq(cronMonitor.workspaceId, workspaceId)));
			if (!row) continue;
			out.push({ title: `Cron monitor ${row.name}`, path: `yard cron show ${row.id}`, text: `Cron monitor ${row.name} (${row.id}): ${row.status}, schedule ${row.schedule} (${row.timezone}), grace ${row.graceSeconds} s${row.maxRuntimeSeconds ? `, max runtime ${row.maxRuntimeSeconds} s` : ""}, last ping ${row.lastPingAt?.toISOString() ?? "never"}, next expected ${row.nextExpectedAt?.toISOString() ?? "unknown"}.` });
		} else if (ref.type === "environment") {
			const [row] = await db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.id, ref.id), eq(monitorEnvironment.workspaceId, workspaceId)));
			if (!row) continue;
			const vars = await db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, row.id));
			out.push({ title: `Environment ${row.name}`, path: "yard env list", text: `Environment ${row.name}${row.isDefault ? " (default)" : ""}: ${vars.map((v) => (v.secret ? `${v.name} (secret, set)` : `${v.name}=${clip(v.value ?? "", 200)}`)).join(", ") || "no variables"}. Use them as {{env.NAME}}.` });
		} else {
			const [row] = await db.select().from(insightBoard).where(and(eq(insightBoard.id, ref.id), eq(insightBoard.workspaceId, workspaceId)));
			if (!row) continue;
			const cards = await db.select().from(insightCard).where(eq(insightCard.boardId, row.id));
			out.push({ title: `Insight board ${row.name}`, path: "yard insight list", text: `Insight board ${row.name} (${row.id}):\n${cards.map((c) => `- ${c.title} (${c.viz}): ${clip(c.sql, 400)}`).join("\n") || "no cards yet"}` });
		}
	}
	return out;
}
