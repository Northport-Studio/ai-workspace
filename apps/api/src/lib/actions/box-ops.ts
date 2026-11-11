import { type ActionStepResult, toolParams } from "@yard/shared/contract";
import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq, isNull, or } from "drizzle-orm";
import { action } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ActionRow } from "./index.ts";

/**
 * `yard action …` in a box (docker/box/yard.ts). An agent in any project or chat lists the actions it may call and
 * runs them with parameters and files from where it works; the result is the run's id and link, and once it ended its
 * output files (or the failing step's log). In the workspace's box an agent also creates actions and proposes changes:
 * those are proposals a person applies, and only when the workspace lets agents change actions. Approval steps still
 * wait for a person: an agent cannot approve.
 */

export type ActionOp = Extract<BoxCliOp, { op: `actions.${string}` }>;
export const isActionOp = (op: BoxCliOp): op is ActionOp => op.op.startsWith("actions.");

interface Caller {
	workspaceId: string;
	orgId: string;
	role: WorkspaceRole;
	userId: string;
	kind: "turn" | "terminal";
	/** The project's slug whose box this is; null: the workspace's box. */
	container: string | null;
	ref: string;
}

export async function actionBoxOp(deps: AppDeps, caller: Caller, request: ActionOp): Promise<unknown> {
	const { db, actions } = deps;
	const canEdit = canEditWorkspace(caller.role);
	const mustEdit = (what: string) => {
		if (!canEdit) throw new RequestError(403, "forbidden", `You can only read this workspace, so you cannot ${what}.`);
	};
	const agent = caller.kind === "turn" ? "Agent" : null;
	const turn = caller.kind === "turn" ? deps.chats.turnOf(caller.ref) : null;
	const chatId = turn?.chatId ?? null;
	const ctr = caller.container ? await deps.containers.bySlug(caller.workspaceId, caller.container) : null;
	const from = { containerId: ctr?.id ?? null, chatId };
	const by = { userId: caller.userId, agent, chatId, containerId: ctr?.id ?? null };
	const base = await actions.baseHref(caller.workspaceId);
	const url = (path: string) => `${deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${base}${path}`;

	/** An action by its tool name, slug or id, in this workspace. */
	const named = async (name: string): Promise<ActionRow> => {
		const [row] = await db
			.select()
			.from(action)
			.where(and(eq(action.workspaceId, caller.workspaceId), isNull(action.archivedAt), or(eq(action.toolName, name), eq(action.slug, name), eq(action.id, name))));
		if (!row) throw new RequestError(404, "action_not_found", `There is no action ${name} here (yard action list shows the ones you may call).`);
		return row;
	};
	/** In a project, only what "Who may call it" lets in; in the workspace's box, the action's own chat may always work on it. */
	const mayCall = (row: ActionRow) => actions.callableBy(row, from) || (!caller.container && !!chatId && row.chatId === chatId);
	const workspaceBoxOnly = (verb: string) => {
		if (caller.container) throw new RequestError(400, "workspace_box_only", `Actions are ${verb} from the workspace's chats (or the action's own chat), not from a project's box. From here, call them: yard action run <name>.`);
	};

	switch (request.op) {
		case "actions.list": {
			const tools = await actions.toolsFor(caller.workspaceId, from);
			if (caller.container) return { tools, all: null };
			const list = await actions.list(caller.workspaceId);
			return { tools, all: list.actions.map((a) => ({ id: a.id, slug: a.slug, title: a.title, kind: a.kind, draft: a.draft, toolName: a.toolName, version: a.version?.number ?? null, stepCount: a.stepCount, scriptOnly: a.agentSteps === 0 })) };
		}
		case "actions.show": {
			const row = await named(request.name);
			if (caller.container && !mayCall(row)) throw notCallable(row);
			const detail = await actions.detail(row, canEdit);
			const m = detail.manifest ?? detail.draftManifest;
			return { action: { id: row.id, slug: row.slug, title: row.title, toolName: row.toolName, draft: detail.draft, version: detail.version?.number ?? null, folder: `~/actions/${row.slug}/` }, manifest: m, params: m ? toolParams(m) : [], callable: mayCall(row), url: url(`/${row.id}`) };
		}
		case "actions.create": {
			mustEdit("create actions");
			workspaceBoxOnly("created");
			const [ws] = [{ id: caller.workspaceId, orgId: caller.orgId }];
			const row = await actions.create(ws, { title: request.title, kind: request.kind ?? "action", files: [], describe: request.describe }, by, request.from);
			const v = await actions.draftVersion(row);
			if (v) await postCard(deps, chatId, `Drafted the action ${row.title}`, { actionVersion: { actionId: row.id, versionId: v.id, title: row.title, branch: v.branch, files: v.filesChanged, problems: v.problems } });
			return { id: row.id, slug: row.slug, branch: row.draftBranch, problems: v?.problems ?? [], url: url(`/${row.id}`) };
		}
		case "actions.edit": {
			workspaceBoxOnly("changed");
			const row = await named(request.name);
			const ref = (await actions.current(row))?.commitSha ?? (await actions.draftVersion(row))?.commitSha;
			if (!ref) throw new RequestError(409, "no_version", "This action has no files yet.");
			const out = await actions.git(caller.workspaceId, { op: "checkout", slug: row.slug, ref, to: request.to });
			return { path: out.path, slug: row.slug };
		}
		case "actions.propose": {
			mustEdit("change actions");
			workspaceBoxOnly("changed");
			const row = await named(request.name);
			const branch = request.branch ? (/^(chat|edit|fix|draft)\//.test(request.branch) ? request.branch : `chat/${request.branch}`) : row.liveAt ? `chat/${row.slug}-${Date.now().toString(36)}` : (row.draftBranch ?? `draft/${row.slug}`);
			const v = await actions.propose(row, { branch, from: request.from, summary: request.summary, fromRunId: request.fromRun, by });
			const [out] = await actions.toVersions([v]);
			await postCard(deps, chatId, `Proposed a change to ${row.title}`, { actionVersion: { actionId: row.id, versionId: v.id, title: row.title, branch: v.branch, files: v.filesChanged, problems: v.problems } });
			return { version: out, url: url(`/${row.id}?tab=versions`) };
		}
		case "actions.run": {
			mustEdit("run actions");
			const row = await named(request.name);
			if (!request.version && !mayCall(row)) throw notCallable(row);
			const params: Record<string, string | string[]> = { ...request.params };
			for (const [k, paths] of Object.entries(request.files)) params[k] = paths;
			const run = await actions.runs.start(row, { inputs: params, skip: [], versionId: request.version, preview: !!request.version }, { userId: caller.userId, trigger: caller.kind === "turn" ? "agent" : "cli", callerContainerId: ctr?.id ?? null, callerChatId: chatId });
			const shown = Object.fromEntries([...Object.entries(request.params), ...Object.entries(request.files).map(([k, v]) => [k, v.map((p) => p.split("/").slice(-2).join("/")).join(", ")])]);
			await postCard(deps, chatId, `Called ${row.toolName}`, { actionRun: { actionId: row.id, runId: run.id, title: row.title, toolName: row.toolName, params: shown } });
			return { runId: run.id, number: run.number, status: run.status, url: url(`/${row.id}/runs/${run.id}`) };
		}
		case "actions.runs.show": {
			const run = await actions.runs.byId(request.id);
			if (!run || run.workspaceId !== caller.workspaceId) throw new RequestError(404, "run_not_found", `There is no run ${request.id} here.`);
			const detail = await actions.runs.detail(run, caller.userId);
			const failed = detail.steps.find((s: ActionStepResult) => s.status === "failed");
			const log = failed ? (await actions.runs.log(run, failed.stepId)).text.slice(-4000) : null;
			return { run: { id: detail.id, number: detail.number, status: detail.status, waitingFor: detail.waitingFor, waitingLabel: detail.waitingLabel, error: detail.error, outputs: detail.outputs, steps: detail.steps.map((s) => ({ id: s.stepId, name: s.name, status: s.status, durationMs: s.durationMs, summary: s.summary })) }, failedLog: log, url: url(`/${run.actionId}/runs/${run.id}`) };
		}
		case "actions.secret.ask": {
			mustEdit("name secrets");
			const row = request.action ? await named(request.action) : null;
			await actions.assertAgentsMayEdit(caller.workspaceId, by);
			const secret = await actions.secrets.put({ id: caller.workspaceId, orgId: caller.orgId }, { name: request.name, scope: row ? "actions" : "workspace", actionIds: row ? [row.id] : [] }, { userId: null, chatId });
			return { name: secret.name, empty: secret.empty, url: url("?tab=secrets") };
		}
		case "actions.tool.add": {
			mustEdit("add tools");
			await actions.assertAgentsMayEdit(caller.workspaceId, by);
			const result = await actions.toolbox.putTool(caller.workspaceId, { name: request.name, version: request.version, script: request.script, source: request.source });
			return result;
		}
	}
}

/** A card in the chat the agent works in: a change it proposed, or an action it called. Never fails the command. */
async function postCard(deps: AppDeps, chatId: string | null, text: string, meta: { actionVersion?: unknown; actionRun?: unknown }): Promise<void> {
	if (!chatId) return;
	try {
		const row = await deps.chats.byId(chatId);
		if (row) await deps.chats.post(row, { role: "system", text, meta: meta as never });
	} catch (err) {
		console.error(JSON.stringify({ tag: "action_card_failed", chatId, error: String(err) }));
	}
}

const notCallable = (row: ActionRow) => new RequestError(403, "not_callable", `${row.title} (${row.toolName}) may not be called from here: its "Who may call it" setting leaves this project or chat out. A person can change that on the action's As a tool tab.`);
