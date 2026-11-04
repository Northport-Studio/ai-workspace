import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq, or } from "drizzle-orm";
import { cronMonitor, flow, flowRun, insightBoard, insightSource, monitorEnvironment, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { sheetPlace } from "../sheets.ts";
import { createEnvironment, declareVariable, type DraftPlace, listEnvironments, putVariable } from "./environments.ts";
import { forAgent, normalizeTables } from "./insights.ts";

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
	/** The project whose box the command runs in; null or absent: the workspace's own box. */
	container?: string | null;
	/** The box session's reference: the turn's id for a turn. */
	ref?: string;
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
	/** The connected database a command names (by id or name), or the only one. */
	const sourceRow = async (ref: string | undefined) => {
		const sources = await db.select().from(insightSource).where(eq(insightSource.workspaceId, caller.workspaceId));
		if (!sources.length) throw new RequestError(409, "no_source", "No database is connected to this workspace. A person connects one first (Add, then Stat, then Connect a database): its address is a secret.");
		const source = ref ? sources.find((s) => s.id === ref || s.name === ref) : sources.length === 1 ? sources[0] : undefined;
		if (!source) throw new RequestError(ref ? 404 : 400, "source_not_found", `Name the database with --source: ${sources.map((s) => s.name).join(", ")}.`);
		return source;
	};
	/**
	 * A database's tables for an agent: names, types and who gets each column's values. No value is read here, and a
	 * table a person turned off is only counted, as the stat's own agent never sees it either.
	 */
	const tablesOut = (row: typeof insightSource.$inferSelect, read: boolean) => {
		const all = normalizeTables(row.tableStructure);
		return {
			source: { id: row.id, name: row.name, display: row.display },
			introspectedAt: row.introspectedAt?.toISOString() ?? null,
			read,
			tables: all.filter((t) => t.visible).map((t) => ({ schema: t.schema, name: t.name, columns: t.columns.map((c) => ({ name: c.name, type: c.type, nullable: c.nullable, access: c.access })) })),
			hidden: all.filter((t) => !t.visible).length,
		};
	};
	// Stats belong to boards: a project does not create them, and `yard insight` is not offered in its box.
	if (request.op.startsWith("insights.") && caller.container) throw new RequestError(403, "not_in_a_project", "yard insight is not available in a project: stats are added on a board, in the workspace's own chat.");
	const link = (path: string) => `${deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${path}`;

	/**
	 * Where a monitor made here goes. In a project's box: always a draft of that project, on its own document. In the
	 * workspace's box: a draft in a document of the workspace when asked (`--draft`, in the canvas `--sheet` or the document the turn was sent from),
	 * else live at once, as when a person makes one by hand.
	 */
	const draftPlace = async (wanted: { draft?: boolean; sheet?: string | null }): Promise<(DraftPlace & { docId: string }) | undefined> => {
		// A project's own monitors, unless the "Draft monitors" dialog asked this turn for drafts on a tab.
		const forTab = caller.kind === "turn" && !!caller.ref && deps.chats.draftsMonitors(caller.ref);
		if (caller.container && !forTab) {
			const project = await deps.containers.bySlug(caller.workspaceId, caller.container);
			if (!project || project.closedAt) throw new RequestError(404, "project_not_found", `There is no open project ${caller.container} in this workspace.`);
			return monitors.drafts.placeFor(caller.workspaceId, caller.userId, project, undefined);
		}
		if (!wanted.draft) {
			if (wanted.sheet) throw new RequestError(400, "invalid_request", "--sheet goes with --draft: a monitor made without --draft runs at once and has no block.");
			return undefined;
		}
		const turnSheet = caller.kind === "turn" && caller.ref ? deps.chats.sheetOfTurn(caller.ref) : null;
		return monitors.drafts.placeFor(caller.workspaceId, caller.userId, null, wanted.sheet ?? turnSheet ?? null);
	};
	/** `--source <repo>:<path>` as rows: the repository must be one of this workspace's. */
	const sourcesOf = async (list: { repo: string; path: string }[] | undefined) => {
		const out: { repoId: string; path: string }[] = [];
		for (const item of list ?? []) {
			const found = await monitors.sources.mounted(caller.workspaceId, { slug: item.repo });
			if (!found) throw new RequestError(404, "repo_not_found", `No repository ${item.repo} is in this workspace (yard repo list shows them), so ${item.repo}:${item.path} cannot be linked.`);
			out.push({ repoId: found.id, path: item.path });
		}
		return out;
	};
	/** Links the files a new monitor was written from, and puts a draft's block where it belongs. Returns what to tell the agent. */
	const settle = async (ref: { kind: "flow" | "cron" | "environment"; id: string; name: string }, place: (DraftPlace & { docId: string }) | undefined, linked: { repoId: string; path: string }[]) => {
		const note = await monitors.sources.add(caller.workspaceId, ref, linked, caller.userId);
		if (place) await monitors.drafts.place(caller.workspaceId, place.docId, [ref]);
		const where = !place ? null : place.containerId ? "a draft of this project: a person merges it into the workspace from the project page" : "a draft in the workspace: a person turns it on from its block";
		return { draft: !!place, ...(where ? { where } : {}), ...(note ? { note } : {}) };
	};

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
			const linked = await sourcesOf(request.sources);
			const place = await draftPlace(request);
			const row = await monitors.flows.create({ id: caller.workspaceId, orgId: caller.orgId }, flowBody, caller.userId, place);
			const told = await settle({ kind: "flow", id: row.id, name: row.name }, place, linked);
			return { flow: await monitors.flows.detail(row, true), url: link(await monitors.flows.flowHref(row.workspaceId, row.id)), ...told };
		}
		case "monitors.flows.update": {
			mustEdit("change flows");
			const row = await flowRow(request.id);
			const patch = { ...request.patch, ...(request.patch.environmentId ? { environmentId: await environmentId(request.patch.environmentId) } : {}) };
			const linked = await sourcesOf(request.sources);
			const updated = await monitors.flows.update(row, patch);
			// Changed steps were written against the files as they are now: the "linked files changed" notice goes.
			if (request.patch.steps) await monitors.sources.confirm(row.workspaceId, { kind: "flow", id: row.id });
			const note = await monitors.sources.add(row.workspaceId, { kind: "flow", id: row.id }, linked, caller.userId);
			return { flow: await monitors.flows.detail(updated, true), ...(note ? { note } : {}) };
		}
		case "monitors.flows.run": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("run flows");
			const row = await flowRow(request.id);
			if (!row.steps.length) throw new RequestError(400, "no_steps", "The flow has no steps: yard flow update it first.");
			await monitors.flows.assertReady(row, "run it");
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
			const linked = await sourcesOf(request.sources);
			const place = await draftPlace(request);
			const row = await monitors.cron.create({ id: caller.workspaceId, orgId: caller.orgId }, request.monitor, caller.userId, place);
			const told = await settle({ kind: "cron", id: row.id, name: row.name }, place, linked);
			return { monitor: await monitors.cron.detail(row, true), ...told };
		}
		case "monitors.env.list":
			return { environments: await listEnvironments(deps, caller.workspaceId) };
		case "monitors.env.set": {
			mustEdit("change environments");
			let [env] = await db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, caller.workspaceId), or(eq(monitorEnvironment.id, request.environment), eq(monitorEnvironment.name, request.environment))));
			const linked = await sourcesOf(request.sources);
			let told: Awaited<ReturnType<typeof settle>> | { draft: boolean; note?: string } = { draft: false };
			if (!env) {
				if (!request.create) throw new RequestError(404, "environment_not_found", `There is no environment ${request.environment}: add --create to make it.`);
				const place = await draftPlace(request);
				env = await createEnvironment(deps, { id: caller.workspaceId, orgId: caller.orgId }, request.environment, { draft: place });
				told = await settle({ kind: "environment", id: env.id, name: env.name }, place, linked);
			} else {
				const note = await monitors.sources.add(caller.workspaceId, { kind: "environment", id: env.id }, linked, caller.userId);
				told = { draft: !env.liveAt, ...(note ? { note } : {}) };
			}
			const secret = request.secret ?? false;
			// A draft's secret is only named: its value is a person's to give, under "Needs you". So is any variable sent without a value.
			// A secret's value arrives sealed by the runner (decision 22); a runner older than the vault still sends `value`.
			const sealed = secret ? (request.sealed ?? null) : null;
			const empty = (request.value == null && !sealed) || (secret && !env!.liveAt);
			if (empty && env!.liveAt) throw new RequestError(400, "invalid_env", `Give ${request.name} a value: only a draft environment can name a variable without one.`);
			if (empty) await declareVariable(deps, env!, { name: request.name, secret, userId: caller.userId });
			else await putVariable(deps, env!, { name: request.name, value: sealed ? null : request.value!, secret, sealed, userId: caller.userId });
			deps.broker.publish(`ws:${caller.workspaceId}`, "monitor.changed", { workspaceId: caller.workspaceId, kind: "environment", id: env!.id });
			return { environment: env!.name, id: env!.id, name: request.name, secret, empty, ...told };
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
			// A box is where a model reads: every stat goes through `forAgent`, which leaves out the values of "Only people" columns.
			return { boards: await monitors.insights.boards(caller.workspaceId), sources: await monitors.insights.sources(caller.workspaceId), stats: (await monitors.insights.stats(caller.workspaceId)).map(forAgent) };
		case "insights.propose": {
			mustEdit("write a stat's query");
			// The stat is the block whose own chat this turn runs in.
			const chatId = caller.kind === "turn" && caller.ref ? deps.chats.chatOfTurn(caller.ref) : null;
			const row = chatId ? await deps.chats.byId(chatId) : null;
			if (!row?.blockId) throw new RequestError(409, "not_a_stat_chat", 'This is not the chat of a stat block, so there is no stat to write the query to. In the workspace\'s chat, yard insight add "<question>" puts a stat on the board.');
			const card = await monitors.insights.propose(row, { sql: request.sql, title: request.title, viz: request.viz, mapping: request.mapping });
			return { card: forAgent(card), note: "Written as a proposal. It has not run: a person approves it on the block first." };
		}
		case "insights.tables": {
			if (request.job) return deps.testBaselines.job(request.job);
			const source = await sourceRow(request.source);
			if (!request.refresh && source.tableStructure.length) return tablesOut(source, false);
			mustEdit("read a database's tables");
			return deps.testBaselines.start(
				monitors.insights.introspect(source).then((read) => tablesOut(read, true)),
				ANSWER_WITHIN_MS,
			);
		}
		case "insights.add": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("add stats");
			const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, caller.userId));
			const [ws] = await db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, caller.workspaceId));
			if (!me || !ws) throw new RequestError(404, "not_found");
			const source = await sourceRow(request.source);
			// On the tab the turn was sent from, unless one is named; a tab the person may not open is not found.
			const turnSheet = caller.kind === "turn" && caller.ref ? deps.chats.sheetOfTurn(caller.ref) : null;
			const place = await sheetPlace(db, caller.userId, caller.workspaceId, request.sheet ?? turnSheet ?? null);
			if (!place) throw new RequestError(404, "sheet_not_found", `There is no tab ${request.sheet ?? ""} you can open in this workspace.`);
			// A database whose tables were never read is read first, so the stat's agent knows what it may query.
			const work = (async () => {
				const read = source.tableStructure.length ? null : await monitors.insights.introspect(source);
				const made = await monitors.insights.addStat(ws, { sheetId: place.sheetId, sourceId: source.id, question: request.question, viz: request.viz }, me);
				return { ...made, card: forAgent(made.card), source: source.name, ...(read ? { tablesRead: read.tableStructure.length } : {}), note: "The stat is in the workspace. Its own agent writes the query now; a person approves it before it runs." };
			})();
			return source.tableStructure.length ? work : deps.testBaselines.start(work, ANSWER_WITHIN_MS);
		}
		case "insights.ask": {
			if (request.job) return deps.testBaselines.job(request.job);
			mustEdit("ask questions");
			const [board] = await db.select().from(insightBoard).where(and(eq(insightBoard.workspaceId, caller.workspaceId), or(eq(insightBoard.id, request.board), eq(insightBoard.name, request.board))));
			if (!board) throw new RequestError(404, "board_not_found", `There is no insight board ${request.board} (yard insight list shows them).`);
			return deps.testBaselines.start(monitors.insights.ask(board, request.question, caller.userId).then((card) => ({ card: forAgent(card) })), ANSWER_WITHIN_MS);
		}
	}
}
