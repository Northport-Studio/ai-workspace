import { and, desc, eq, inArray } from "drizzle-orm";
import { cronMonitor, flow, flowRun, flowStepResult, insightBoard, insightCard, monitorEnvironment, monitorEnvVar, monitorSource, repo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { forAgent, resultText } from "./insights.ts";
import { varIsSet } from "./pending.ts";
import { sourceChanged } from "./sources.ts";

/**
 * What a selected monitor block tells the agent (chat context): a flow's steps and its last failed run's failing step,
 * a cron monitor's state, an environment's variable names (never a secret's value), an insight board's cards. Only
 * monitors of the chat's own workspace are described. A draft says it is one, and a monitor with linked files names
 * them and which changed in which commit ("Ask the agent to check"): the agent reads the change itself in the
 * workspace's copy of the repository.
 */

export interface MonitorRef {
	type: "flow" | "cron" | "insight" | "environment";
	id: string;
	title: string;
}

/** The workspace's monitors with these ids (`flw_…`, `cmon_…`, `menv_…`), in the order asked; an id that is not one of them is left out. */
export async function monitorRefs(deps: Pick<AppDeps, "db">, workspaceId: string, ids: string[]): Promise<MonitorRef[]> {
	const wanted = [...new Set(ids)];
	if (!wanted.length) return [];
	const { db } = deps;
	const [flows, crons, envs] = await Promise.all([
		db.select({ id: flow.id, name: flow.name }).from(flow).where(and(eq(flow.workspaceId, workspaceId), inArray(flow.id, wanted))),
		db.select({ id: cronMonitor.id, name: cronMonitor.name }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, workspaceId), inArray(cronMonitor.id, wanted))),
		db.select({ id: monitorEnvironment.id, name: monitorEnvironment.name }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, workspaceId), inArray(monitorEnvironment.id, wanted))),
	]);
	const found = new Map<string, MonitorRef>();
	for (const row of flows) found.set(row.id, { type: "flow", id: row.id, title: row.name });
	for (const row of crons) found.set(row.id, { type: "cron", id: row.id, title: row.name });
	for (const row of envs) found.set(row.id, { type: "environment", id: row.id, title: row.name });
	return wanted.flatMap((id) => found.get(id) ?? []);
}

/** The context line of a monitor named with the message itself, in the form a monitor block's line has. */
export function monitorLine(ref: MonitorRef): string {
	const kind = { flow: "FLOW", cron: "CRON MONITOR", environment: "ENVIRONMENT", insight: "INSIGHT BOARD" }[ref.type];
	const how = ref.type === "flow" ? `yard flow show ${ref.id}` : ref.type === "cron" ? `yard cron show ${ref.id}` : ref.type === "environment" ? "yard env list" : "yard insight list";
	return `- ${kind} “${ref.title}” — ${how} (named with the message: described under notes)`;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

const DRAFT = "It is a draft: it does not run on a schedule and has no URL until a person turns it on.";

/** The files a monitor was written from, and for the ones that changed since, the commit to look at. */
async function linkedFiles(deps: Pick<AppDeps, "db">, kind: "flow" | "cron" | "environment", id: string): Promise<string[]> {
	const rows = await deps.db.select({ source: monitorSource, slug: repo.slug }).from(monitorSource).innerJoin(repo, eq(repo.id, monitorSource.repoId)).where(and(eq(monitorSource.monitorKind, kind), eq(monitorSource.monitorId, id)));
	if (!rows.length) return [];
	const lines = ["Linked files (what it was written from; paths are under repos/):"];
	for (const { source, slug } of rows) {
		const where = `repos/${slug}/${source.path}`;
		if (!sourceChanged(source)) lines.push(`- ${where}`);
		else if (source.gone) lines.push(`- ${where}: deleted or moved since${source.commitSha ? `, in commit ${source.commitSha}${source.commitAuthor ? ` by ${source.commitAuthor}` : ""} (git -C repos/${slug} show ${source.commitSha.slice(0, 12)} --stat)` : ""}`);
		else lines.push(`- ${where}: changed since${source.commitSha ? `, last in commit ${source.commitSha}${source.commitAuthor ? ` by ${source.commitAuthor}` : ""}` : ""} (git -C repos/${slug} diff ${source.linkedBlob} ${source.currentBlob} shows what changed)`);
	}
	if (rows.some(({ source }) => sourceChanged(source))) lines.push(kind === "flow" ? `Say whether the flow still holds. If its steps must change, propose them, and when the person agrees apply them with yard flow update ${id} <file.json> (that also marks the files as checked).` : "Say whether it still holds.");
	return lines;
}

export async function describeMonitors(deps: Pick<AppDeps, "db">, workspaceId: string, refs: MonitorRef[]): Promise<{ title: string; path: string; text: string }[]> {
	const { db } = deps;
	const out: { title: string; path: string; text: string }[] = [];
	for (const ref of refs.slice(0, 10)) {
		if (ref.type === "flow") {
			const [row] = await db.select().from(flow).where(and(eq(flow.id, ref.id), eq(flow.workspaceId, workspaceId)));
			if (!row) continue;
			const lines = [`Flow ${row.name} (${row.id}), ${row.active && row.schedule ? `every ${row.schedule}` : "on demand"}${row.environmentId ? `, environment ${row.environmentId}` : ""}.`, ...(row.liveAt ? [] : [DRAFT]), "Steps:"];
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
			lines.push(...(await linkedFiles(deps, "flow", row.id)));
			out.push({ title: `Flow ${row.name}`, path: `yard flow show ${row.id}`, text: lines.join("\n") });
		} else if (ref.type === "cron") {
			const [row] = await db.select().from(cronMonitor).where(and(eq(cronMonitor.id, ref.id), eq(cronMonitor.workspaceId, workspaceId)));
			if (!row) continue;
			out.push({ title: `Cron monitor ${row.name}`, path: `yard cron show ${row.id}`, text: `Cron monitor ${row.name} (${row.id}): ${row.status}, schedule ${row.schedule} (${row.timezone}), grace ${row.graceSeconds} s${row.maxRuntimeSeconds ? `, max runtime ${row.maxRuntimeSeconds} s` : ""}, last ping ${row.lastPingAt?.toISOString() ?? "never"}, next expected ${row.nextExpectedAt?.toISOString() ?? "unknown"}.${row.liveAt ? "" : ` ${DRAFT}`}${(await linkedFiles(deps, "cron", row.id)).map((line) => `\n${line}`).join("")}` });
		} else if (ref.type === "environment") {
			const [row] = await db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.id, ref.id), eq(monitorEnvironment.workspaceId, workspaceId)));
			if (!row) continue;
			const vars = await db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, row.id));
			out.push({ title: `Environment ${row.name}`, path: "yard env list", text: `Environment ${row.name}${row.isDefault ? " (default)" : ""}: ${vars.map((v) => (v.secret ? `${v.name} (secret, ${varIsSet(v) ? "set" : "not set: a person gives it"})` : varIsSet(v) ? `${v.name}=${clip(v.value ?? "", 200)}` : `${v.name} (no value yet)`)).join(", ") || "no variables"}. Use them as {{env.NAME}}.${row.liveAt ? "" : ` ${DRAFT}`}${(await linkedFiles(deps, "environment", row.id)).map((line) => `\n${line}`).join("")}` });
		} else {
			const [row] = await db.select().from(insightBoard).where(and(eq(insightBoard.id, ref.id), eq(insightBoard.workspaceId, workspaceId)));
			if (!row) continue;
			const cards = await db.select().from(insightCard).where(eq(insightCard.boardId, row.id));
			out.push({ title: `Insight board ${row.name}`, path: "yard insight list", text: `Insight board ${row.name} (${row.id}):\n${cards.map((c) => `- ${c.title} (${c.viz}): ${clip(c.sql, 400)}`).join("\n") || "no cards yet"}` });
		}
	}
	return out;
}

/** How many of a kind "Draft monitors" names to the agent; a workspace with more says how many it left out. */
const EXISTING_LIMIT = 40;

/**
 * What a workspace already has, for "Draft monitors": one line per flow, cron monitor and environment, drafts and
 * the ones projects have not merged included, each with what it checks and the files it was written from. The agent
 * drafts only what these do not cover. Variables are named, never given.
 */
export async function existingMonitorLines(deps: Pick<AppDeps, "db">, workspaceId: string): Promise<string[]> {
	const { db } = deps;
	const [flows, crons, envs, sources] = await Promise.all([
		db.select().from(flow).where(eq(flow.workspaceId, workspaceId)).orderBy(flow.name),
		db.select().from(cronMonitor).where(eq(cronMonitor.workspaceId, workspaceId)).orderBy(cronMonitor.name),
		db.select().from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, workspaceId)).orderBy(monitorEnvironment.name),
		db.select({ kind: monitorSource.monitorKind, monitorId: monitorSource.monitorId, path: monitorSource.path, slug: repo.slug }).from(monitorSource).innerJoin(repo, eq(repo.id, monitorSource.repoId)).where(eq(monitorSource.workspaceId, workspaceId)),
	]);
	const vars = envs.length ? await db.select({ environmentId: monitorEnvVar.environmentId, name: monitorEnvVar.name }).from(monitorEnvVar).where(inArray(monitorEnvVar.environmentId, envs.map((env) => env.id))) : [];
	const from = (kind: string, id: string) => {
		const files = sources.filter((source) => source.kind === kind && source.monitorId === id).map((source) => `repos/${source.slug}/${source.path}`);
		return files.length ? `; written from ${files.join(", ")}` : "";
	};
	const state = (row: { liveAt: Date | null; containerId?: string | null }) => (row.liveAt ? "running" : row.containerId ? "a project's draft" : "draft");
	const capped = <T>(rows: T[], noun: string, line: (row: T) => string) => [...rows.slice(0, EXISTING_LIMIT).map(line), ...(rows.length > EXISTING_LIMIT ? [`- ${rows.length - EXISTING_LIMIT} more ${noun}: \`yard ${noun === "environments" ? "env" : noun === "flows" ? "flow" : "cron"} list\` names them.`] : [])];
	return [
		...capped(flows, "flows", (row) => `- Flow “${row.name}” (${row.id}), ${state(row)}: ${row.steps.slice(0, 8).map((step) => `${step.method} ${clip(step.url, 120)}`).join(", ") || "no steps yet"}${row.steps.length > 8 ? `, and ${row.steps.length - 8} more` : ""}${from("flow", row.id)}`),
		...capped(crons, "cron monitors", (row) => `- Cron monitor “${row.name}” (${row.id}), ${state(row)}: schedule ${row.schedule} (${row.timezone})${from("cron", row.id)}`),
		...capped(envs, "environments", (row) => `- Environment “${row.name}” (${row.id}), ${state(row)}: ${vars.filter((v) => v.environmentId === row.id).map((v) => v.name).join(", ") || "no variables"}${from("environment", row.id)}`),
	];
}

/** Stats given to one turn at most. */
const STATS_PER_TURN = 30;

/** What a turn was given of the workspace's stats, for the line the API adds under its answer. */
export interface StatsRead {
	/** The titles of the stats that were read. */
	read: string[];
	/** The names of the columns whose values were left out ("Only people"), each once. */
	withheld: string[];
}

/**
 * The stats a message brings as context (Insights): for each, its title, its approved query and its last result as
 * `forAgent` gives it, so no value of an "Only people" column is in the text. `open`: the tabs the sender may open
 * (the first tab is always theirs); a stat on another tab, or of another workspace, is left out. Only approved stats
 * are described: a proposed one has no result.
 */
export async function describeStats(deps: Pick<AppDeps, "monitors">, workspaceId: string, open: ReadonlySet<string>, wanted: { statIds?: string[]; allStats?: boolean }): Promise<{ notes: { title: string; path: string; text: string }[]; lines: string[]; refs: { id: string; type: "stat"; title: string }[]; read: StatsRead } | null> {
	const ids = new Set(wanted.statIds ?? []);
	if (!wanted.allStats && !ids.size) return null;
	const mine = (await deps.monitors.insights.stats(workspaceId)).filter((card) => (card.sheetId === null || open.has(card.sheetId)) && card.status === "approved" && (wanted.allStats || ids.has(card.id)));
	const stats = mine.slice(0, STATS_PER_TURN).map(forAgent);
	const withheld = new Set<string>();
	const notes = stats.map((stat) => {
		for (const name of stat.withheld) withheld.add(name);
		const from = [stat.sourceName, stat.tables.join(", ")].filter(Boolean).join(": ");
		return { title: `Stat ${stat.title}`, path: "yard insight list", text: [`Stat “${stat.title}” (${stat.id}), shown as ${stat.viz}${from ? `, from ${from}` : ""}.`, `Question: ${stat.question}`, "Approved query:", stat.sql, "", resultText(stat)].join("\n") };
	});
	return {
		notes,
		lines: stats.map((stat) => `- STAT “${stat.title}” — its query and last result are under notes (given with the message)`),
		refs: stats.map((stat) => ({ id: stat.id, type: "stat" as const, title: stat.title })),
		read: { read: stats.map((stat) => stat.title), withheld: [...withheld] },
	};
}

/**
 * The line the API puts under an answer of a turn that was given stats. The model does not write it and cannot change
 * it: it says what the turn was given, not what the model says it used.
 */
export function statsReadLine(read: StatsRead): string {
	if (!read.read.length) return "";
	const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
	const first = `Read: ${list(read.read)}.`;
	return read.withheld.length ? `${first} Not read: ${list(read.withheld)}, which ${read.withheld.length === 1 ? "is" : "are"} set to "Only people".` : first;
}
