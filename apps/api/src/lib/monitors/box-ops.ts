import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq, or } from "drizzle-orm";
import { cronMonitor, flow, flowRun, insightBoard, monitorEnvironment } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { listEnvironments, putVariable } from "./environments.ts";

/**
 * `yard flow|cron|env|insight` in a box (docker/box/yard.ts): the same libraries as the routes, for the person the
 * box session names, in that box's workspace only. An agent can write a flow, run it, read the failing step and fix
 * it in one turn.
 */

export type MonitorOp = Extract<BoxCliOp, { op: `monitors.${string}` | `insights.${string}` | `incidents.${string}` }>;

export const isMonitorOp = (op: BoxCliOp): op is MonitorOp => op.op.startsWith("monitors.") || op.op.startsWith("insights.") || op.op.startsWith("incidents.");

interface Caller {
	workspaceId: string;
	orgId: string;
	role: WorkspaceRole;
	userId: string;
	/** An agent turn's runs are recorded as `agent`, a terminal's as `manual`. */
	kind: "turn" | "terminal";
}

/** How long a box call waits before answering `pending` (the link gives a call 30 s). */
const ANSWER_WITHIN_MS = 20_000;

export async function monitorBoxOp(deps: AppDeps, caller: Caller, request: MonitorOp): Promise<unknown> {
	const { db, monitors } = deps;
	const canEdit = canEditWorkspace(caller.role);
	const mustEdit = (what: string) => {
		if (!canEdit) throw new RequestError(403, "forbidden", `You can only read this workspace, so you cannot ${what}.`);
	};
	const flowRow = async (id: string) => {
		const [row] = await db.select().from(flow).where(and(eq(flow.id, id), eq(flow.workspaceId, caller.workspaceId)));
		if (!row) throw new RequestError(404, "flow_not_found", `There is no flow ${id} in this workspace (yard flow list shows them).`);
		return row;
	};
	const environmentId = async (ref: string | undefined) => {
		if (!ref) return undefined;
		const [env] = await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, caller.workspaceId), or(eq(monitorEnvironment.id, ref), eq(monitorEnvironment.name, ref))));
		if (!env) throw new RequestError(404, "environment_not_found", `There is no environment ${ref} (yard env list shows them).`);
		return env.id;
	};
	const incidentOf = async (id: string) => {
		const row = await deps.status.incident(id);
		if (!row || row.workspaceId !== caller.workspaceId) throw new RequestError(404, "incident_not_found", `There is no incident ${id} in this workspace (yard incident list shows them).`);
		const page = await deps.status.page(row.pageId);
		if (!page) throw new RequestError(404, "incident_not_found");
		return { row, page };
	};
	const link = (path: string) => `${deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${path}`;

	switch (request.op) {
		case "monitors.flows.list":
			return { flows: await monitors.flows.list(caller.workspaceId, canEdit) };
		case "monitors.flows.show": {
			const row = await flowRow(request.id);
			const detail = await monitors.flows.detail(row, canEdit);
			const last = detail.lastRun ? await monitors.flows.getRun(detail.lastRun.id) : null;
			return { flow: detail, lastRun: last ? await monitors.flows.runDetail(last) : null, url: link(await monitors.flows.flowHref(row.workspaceId, row.id)) };
		}
		case "monitors.flows.create": {
			mustEdit("create flows");
			const flowBody = { ...request.flow, environmentId: await environmentId(request.flow.environmentId ?? undefined) ?? null };
			const row = await monitors.flows.create({ id: caller.workspaceId, orgId: caller.orgId }, flowBody, caller.userId);
			return { flow: await monitors.flows.detail(row, true), url: link(await monitors.flows.flowHref(row.workspaceId, row.id)) };
		}
		case "monitors.flows.update": {
			mustEdit("change flows");
			const row = await flowRow(request.id);
			const patch = { ...request.patch, ...(request.patch.environmentId ? { environmentId: await environmentId(request.patch.environmentId) } : {}) };
			return { flow: await monitors.flows.detail(await monitors.flows.update(row, patch), true) };
		}
		case "monitors.flows.run": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("run flows");
			const row = await flowRow(request.id);
			if (!row.steps.length) throw new RequestError(400, "no_steps", "The flow has no steps: yard flow update it first.");
			const envId = await environmentId(request.environment);
			const work = monitors.flows.run(row, { trigger: caller.kind === "turn" ? "agent" : "manual", userId: caller.userId, ...(envId ? { environmentId: envId } : {}) }).then(async (run) => (run ? { run: await monitors.flows.runDetail(run) } : { run: null }));
			return deps.testBaselines.start(work, ANSWER_WITHIN_MS);
		}
		case "monitors.flows.runs": {
			const row = await flowRow(request.id);
			return await monitors.flows.runs(row.id, request.limit ?? 20);
		}
		case "monitors.runs.show": {
			const [run] = await db.select().from(flowRun).where(and(eq(flowRun.id, request.id), eq(flowRun.workspaceId, caller.workspaceId)));
			if (!run) throw new RequestError(404, "run_not_found", `There is no run ${request.id} in this workspace.`);
			return { run: await monitors.flows.runDetail(run) };
		}
		case "monitors.cron.list":
			return { monitors: await monitors.cron.list(caller.workspaceId, canEdit) };
		case "monitors.cron.show": {
			const [row] = await db.select().from(cronMonitor).where(and(eq(cronMonitor.id, request.id), eq(cronMonitor.workspaceId, caller.workspaceId)));
			if (!row) throw new RequestError(404, "cron_not_found", `There is no cron monitor ${request.id} in this workspace.`);
			return { monitor: await monitors.cron.detail(row, canEdit), executions: await monitors.cron.executions(row.id, 20) };
		}
		case "monitors.cron.create": {
			mustEdit("create cron monitors");
			const row = await monitors.cron.create({ id: caller.workspaceId, orgId: caller.orgId }, request.monitor, caller.userId);
			return { monitor: await monitors.cron.detail(row, true) };
		}
		case "monitors.env.list":
			return { environments: await listEnvironments(deps, caller.workspaceId) };
		case "monitors.env.set": {
			mustEdit("change environments");
			let [env] = await db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, caller.workspaceId), or(eq(monitorEnvironment.id, request.environment), eq(monitorEnvironment.name, request.environment))));
			if (!env) {
				if (!request.create) throw new RequestError(404, "environment_not_found", `There is no environment ${request.environment}: add --create to make it.`);
				const [first] = await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, caller.workspaceId)).limit(1);
				[env] = await db.insert(monitorEnvironment).values({ orgId: caller.orgId, workspaceId: caller.workspaceId, name: request.environment, isDefault: !first }).returning();
			}
			await putVariable(deps, env!, { name: request.name, value: request.value, secret: request.secret ?? false, userId: caller.userId });
			deps.broker.publish(`ws:${caller.workspaceId}`, "monitor.changed", { workspaceId: caller.workspaceId, kind: "environment", id: env!.id });
			return { environment: env!.name, name: request.name, secret: request.secret ?? false };
		}
		case "incidents.list":
			return { incidents: await deps.status.listIncidents({ workspaceId: caller.workspaceId }, 50) };
		case "incidents.show": {
			const { row } = await incidentOf(request.id);
			return { incident: await deps.status.incidentDto(row), postmortem: await deps.status.postmortemDto(row, await deps.status.postmortemRow(row.id)) };
		}
		case "incidents.update": {
			mustEdit("post incident updates");
			const { row, page } = await incidentOf(request.id);
			await deps.status.addUpdate(row, page, { status: request.status, body: request.body }, caller.userId);
			return { incident: await deps.status.incidentDto((await deps.status.incident(row.id))!) };
		}
		case "incidents.postmortem": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("draft postmortems");
			const { row, page } = await incidentOf(request.id);
			const draft = await deps.status.drafts.request(row, page, request.kind ?? "postmortem", caller.userId);
			// The draft is written in the background; wait for it here so the agent can read it in the same turn.
			const work = (async () => {
				const until = Date.now() + 120_000;
				for (;;) {
					const fresh = await deps.status.drafts.get(draft.id);
					if (fresh && fresh.status !== "pending") return { draft: await deps.status.drafts.detail(fresh) };
					if (Date.now() > until) throw new RequestError(504, "agent_timeout", "The draft is still being written; look at it in Monitors → Incidents.");
					await new Promise((r) => setTimeout(r, 1000));
				}
			})();
			return deps.testBaselines.start(work, ANSWER_WITHIN_MS);
		}
		case "insights.list":
			return { boards: await monitors.insights.boards(caller.workspaceId), sources: await monitors.insights.sources(caller.workspaceId) };
		case "insights.ask": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("ask questions");
			const [board] = await db.select().from(insightBoard).where(and(eq(insightBoard.workspaceId, caller.workspaceId), or(eq(insightBoard.id, request.board), eq(insightBoard.name, request.board))));
			if (!board) throw new RequestError(404, "board_not_found", `There is no insight board ${request.board} (yard insight list shows them).`);
			return deps.testBaselines.start(monitors.insights.ask(board, request.question, caller.userId).then((card) => ({ card })), ANSWER_WITHIN_MS);
		}
	}
}
