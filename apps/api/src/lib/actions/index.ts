import {
	ACTIONS_RUNNER_VERSION,
	type ActionGitOp,
	type MethodParams,
	type MethodResult,
	type runnerMethods,
} from "@yard/shared/protocol";
import {
	ActionManifest,
	type ActionDetail,
	type ActionFileWrite,
	type ActionGitState,
	type ActionList,
	type ActionSettings,
	type ActionSummary,
	type ActionToolSpec,
	toolParams,
	type ActionTrigger,
	type ActionVersion,
	type CreateActionBody,
	type PatchActionBody,
	defaultToolName,
	manifestProblems,
} from "@yard/shared/contract";
import { actionsHref, compareVersions, newId, RequestError } from "@yard/shared";
import { and, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { action, actionRun, actionSettings, actionTrigger, actionVersion, org, runner, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { ActionRuns } from "./runs.ts";
import { ActionSecrets } from "./secrets.ts";
import { ActionToolbox } from "./toolbox.ts";
import { ActionTriggers } from "./triggers.ts";

export type ActionRow = typeof action.$inferSelect;
export type VersionRow = typeof actionVersion.$inferSelect;
type Methods = typeof runnerMethods;
type ActionMethod = Extract<keyof Methods, `actions.${string}`>;

/** Who made a change: a person, or an agent on a person's behalf. */
export interface ActionAuthor {
	userId: string;
	agent?: string | null;
	chatId?: string | null;
	containerId?: string | null;
}

export const DEFAULT_SETTINGS: ActionSettings = { gitEnabled: false, remoteRepo: null, branch: "main", inbound: "apply_after_review", runnerId: null, maxParallel: 3, keepRunsDays: 30, agentsMayEdit: true, notifyUserIds: [] };

export const actionNotFound = () => new RequestError(404, "action_not_found", "There is no such action here.");

/** `action.yaml` parsed and checked: the manifest, or what is wrong with it (each problem names its field). */
export function parseManifest(text: string | null): { manifest: ActionManifest | null; problems: string[] } {
	if (text === null) return { manifest: null, problems: ["action.yaml is missing"] };
	let raw: unknown;
	try {
		raw = Bun.YAML.parse(text);
	} catch (err) {
		return { manifest: null, problems: [`action.yaml is not valid YAML: ${err instanceof Error ? err.message : String(err)}`] };
	}
	const parsed = ActionManifest.safeParse(raw);
	if (!parsed.success) return { manifest: null, problems: manifestProblems(parsed.error) };
	return { manifest: parsed.data, problems: [] };
}

/** A starting `action.yaml` for an action someone only described. */
export function starterManifest(title: string, kind: "action" | "workflow", describe?: string): string {
	const description = (describe ?? "").trim();
	return [
		`kind: ${kind}`,
		`title: ${JSON.stringify(title)}`,
		...(description ? [`description: ${JSON.stringify(description)}`] : []),
		"inputs: []",
		"steps:",
		"  - id: run",
		"    name: Run",
		"    kind: script",
		"    run: run.sh",
		"",
	].join("\n");
}

export const actionSlug = (title: string) =>
	title
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.replace(/^[^a-z]+/, "")
		.slice(0, 48) || "action";

/**
 * Actions of workspaces (docs/public/features/actions.md). The files live on the runner (`actions/`, a git
 * repository in the workspace home); this keeps the rows, decides who may do what, and orchestrates runs.
 */
export class Actions {
	readonly runs: ActionRuns;
	readonly secrets: ActionSecrets;
	readonly toolbox: ActionToolbox;
	readonly triggers: ActionTriggers;

	constructor(private readonly deps: AppDeps) {
		this.secrets = new ActionSecrets(deps, this);
		this.runs = new ActionRuns(deps, this);
		this.toolbox = new ActionToolbox(deps, this);
		this.triggers = new ActionTriggers(deps, this);
	}

	install(): void {
		this.runs.install();
		this.triggers.install();
	}

	start(): void {
		this.triggers.start((name, job) => this.deps.cluster.leader(name, job));
	}

	stop(): void {
		this.triggers.stop();
	}

	// Runner -----------------------------------------------------------------

	/** The runner actions run on: the settings' one, else the workspace's. 409 when it is offline or too old. */
	async runnerOf(workspaceId: string, preferred?: string | null): Promise<string> {
		const settings = await this.settings(workspaceId);
		const [row] = await this.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
		const runnerId = preferred && this.deps.links.isOnline(preferred) ? preferred : settings.runnerId && this.deps.links.isOnline(settings.runnerId) ? settings.runnerId : row?.runnerId;
		if (!runnerId) throw new RequestError(409, "runner_offline", "This workspace has no computer, so actions cannot run.");
		if (!this.deps.links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so actions cannot run.");
		const [r] = await this.deps.db.select({ version: runner.version }).from(runner).where(eq(runner.id, runnerId));
		const version = this.deps.links.version(runnerId) ?? r?.version;
		if (version && compareVersions(version, ACTIONS_RUNNER_VERSION) < 0) throw outdated();
		return runnerId;
	}

	async call<M extends ActionMethod>(runnerId: string, method: M, params: MethodParams<Methods, M>, timeoutMs = 120_000): Promise<MethodResult<Methods, M>> {
		try {
			return (await this.deps.links.call(runnerId, method, params as never, { timeoutMs })) as MethodResult<Methods, M>;
		} catch (err) {
			if (err instanceof RequestError && err.code === "unknown_method") throw outdated();
			throw err;
		}
	}

	async git<O extends ActionGitOp>(workspaceId: string, op: O, runnerId?: string) {
		const settings = await this.settings(workspaceId);
		const id = runnerId ?? (await this.runnerOf(workspaceId));
		return this.call(id, "actions.git", { workspaceId, requestId: newId("act").slice(4), mainBranch: settings.branch, op }, 5 * 60_000) as Promise<Extract<MethodResult<Methods, "actions.git">, { op: O["op"] }>>;
	}

	// Settings ----------------------------------------------------------------

	async settings(workspaceId: string): Promise<ActionSettings & { pushedAt: Date | null; pushError: string | null }> {
		const [row] = await this.deps.db.select().from(actionSettings).where(eq(actionSettings.workspaceId, workspaceId));
		if (!row) return { ...DEFAULT_SETTINGS, pushedAt: null, pushError: null };
		return { gitEnabled: row.gitEnabled, remoteRepo: row.remoteRepo, branch: row.branch, inbound: row.inbound, runnerId: row.runnerId, maxParallel: row.maxParallel, keepRunsDays: row.keepRunsDays, agentsMayEdit: row.agentsMayEdit, notifyUserIds: row.notifyUserIds, pushedAt: row.pushedAt, pushError: row.pushError };
	}

	async putSettings(workspaceId: string, patch: Partial<ActionSettings>): Promise<ActionSettings> {
		const current = await this.settings(workspaceId);
		const next = { ...current, ...patch };
		if (next.gitEnabled && !next.remoteRepo) throw new RequestError(400, "remote_required", "Choose the repository to push actions to.");
		if (next.remoteRepo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(next.remoteRepo)) throw new RequestError(400, "invalid_remote", "Name the repository as owner/name.");
		if (patch.branch && !/^[A-Za-z0-9._\-/]{1,100}$/.test(patch.branch)) throw new RequestError(400, "invalid_branch", "That is not a branch name.");
		const values = { gitEnabled: next.gitEnabled, remoteRepo: next.remoteRepo, branch: next.branch, inbound: next.inbound, runnerId: next.runnerId, maxParallel: next.maxParallel, keepRunsDays: next.keepRunsDays, agentsMayEdit: next.agentsMayEdit, notifyUserIds: next.notifyUserIds, updatedAt: new Date() };
		await this.deps.db.insert(actionSettings).values({ workspaceId, ...values }).onConflictDoUpdate({ target: actionSettings.workspaceId, set: values });
		this.changed(workspaceId, null);
		if (next.gitEnabled && !current.gitEnabled) void this.push(workspaceId);
		const { pushedAt: _p, pushError: _e, ...out } = { ...next, pushedAt: null, pushError: null };
		return out;
	}

	async gitState(workspaceId: string): Promise<ActionGitState> {
		const s = await this.settings(workspaceId);
		return { enabled: s.gitEnabled, remote: s.remoteRepo, branch: s.branch, pushedAt: s.pushedAt?.toISOString() ?? null, pushError: s.pushError };
	}

	/** Pushes the actions branch (and open proposals' branches) to the remote, when git is on. Never throws. */
	async push(workspaceId: string, branches?: string[]): Promise<void> {
		const s = await this.settings(workspaceId);
		if (!s.gitEnabled || !s.remoteRepo) return;
		try {
			const url = await this.remoteUrl(workspaceId, s.remoteRepo);
			let error: string | null = null;
			for (const branch of [s.branch, ...(branches ?? [])]) {
				const r = await this.git(workspaceId, { op: "push", url, branch });
				if (!r.ok) error = r.error ?? "push failed";
			}
			await this.deps.db.update(actionSettings).set(error ? { pushError: error } : { pushedAt: new Date(), pushError: null }).where(eq(actionSettings.workspaceId, workspaceId));
		} catch (err) {
			await this.deps.db.update(actionSettings).set({ pushError: err instanceof Error ? err.message : String(err) }).where(eq(actionSettings.workspaceId, workspaceId));
		}
		this.changed(workspaceId, null);
	}

	/** An authenticated HTTPS URL for the remote, with a short-lived installation token that may write it. */
	async remoteUrl(workspaceId: string, fullName: string): Promise<string> {
		const [ws] = await this.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId));
		const token = ws ? await this.deps.repos.installationWriteToken(ws.orgId, fullName) : null;
		if (!token) throw new RequestError(409, "remote_unreachable", `Yard's GitHub App cannot push to ${fullName}: install it on that repository.`);
		const host = new URL(this.deps.env.GITHUB_WEB_URL);
		return `${host.protocol}//x-access-token:${token}@${host.host}/${fullName}.git`;
	}

	/**
	 * Commits pushed to the remote from elsewhere: a proposed version of each action they changed ("Apply after review"),
	 * applied at once ("Apply"), or nothing ("Ignore").
	 */
	async pullRemote(workspaceId: string, by: string): Promise<number> {
		const s = await this.settings(workspaceId);
		if (!s.gitEnabled || !s.remoteRepo || s.inbound === "ignore") return 0;
		const url = await this.remoteUrl(workspaceId, s.remoteRepo);
		const fetched = await this.git(workspaceId, { op: "fetch", url, branch: s.branch });
		if (!fetched.sha) return 0;
		const head = await this.git(workspaceId, { op: "head", branch: s.branch });
		if (head.sha === fetched.sha) return 0;
		let n = 0;
		for (const row of await this.deps.db.select().from(action).where(and(eq(action.workspaceId, workspaceId), isNull(action.archivedAt)))) {
			const diff = await this.git(workspaceId, { op: "diff", base: head.sha, head: fetched.sha, slug: row.slug });
			if (!diff.files.length) continue;
			const version = await this.recordVersion(row, { branch: `refs/remotes/origin/${s.branch}`, sha: fetched.sha, summary: "Changed in the repository", author: { userId: by } });
			if (s.inbound === "apply" && !version.problems.length) await this.apply(version, by);
			n++;
		}
		return n;
	}

	// Rows --------------------------------------------------------------------

	async byId(id: string): Promise<ActionRow | null> {
		const [row] = await this.deps.db.select().from(action).where(eq(action.id, id));
		return row ?? null;
	}

	async version(id: string): Promise<VersionRow | null> {
		const [row] = await this.deps.db.select().from(actionVersion).where(eq(actionVersion.id, id));
		return row ?? null;
	}

	async current(row: ActionRow): Promise<VersionRow | null> {
		return row.currentVersionId ? this.version(row.currentVersionId) : null;
	}

	/** The newest proposal on the action's draft branch, for a draft's page. */
	async draftVersion(row: ActionRow): Promise<VersionRow | null> {
		const [v] = await this.deps.db
			.select()
			.from(actionVersion)
			.where(and(eq(actionVersion.actionId, row.id), eq(actionVersion.status, "proposed")))
			.orderBy(desc(actionVersion.createdAt))
			.limit(1);
		return v ?? null;
	}

	changed(workspaceId: string, actionId: string | null): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "action.changed", { type: "action.changed", actionId });
	}

	async list(workspaceId: string, opts: { archived?: boolean } = {}): Promise<ActionList> {
		const rows = await this.deps.db
			.select()
			.from(action)
			.where(and(eq(action.workspaceId, workspaceId), opts.archived ? undefined : isNull(action.archivedAt)))
			.orderBy(action.createdAt);
		return { actions: await this.summaries(rows), git: await this.gitState(workspaceId) };
	}

	async summaries(rows: ActionRow[]): Promise<ActionSummary[]> {
		if (!rows.length) return [];
		const { db } = this.deps;
		const ids = rows.map((r) => r.id);
		const versions = await db.select().from(actionVersion).where(inArray(actionVersion.actionId, ids));
		const byId = new Map(versions.map((v) => [v.id, v]));
		const counts = await db.select({ actionId: actionRun.actionId, n: sql<number>`count(*)::int` }).from(actionRun).where(and(inArray(actionRun.actionId, ids), eq(actionRun.preview, false))).groupBy(actionRun.actionId);
		const last = await db
			.selectDistinctOn([actionRun.actionId])
			.from(actionRun)
			.where(and(inArray(actionRun.actionId, ids), eq(actionRun.preview, false)))
			.orderBy(actionRun.actionId, desc(actionRun.createdAt));
		const lastBy = new Map(last.map((r) => [r.actionId, r]));
		const countBy = new Map(counts.map((c) => [c.actionId, c.n]));
		return rows.map((row) => {
			const cur = row.currentVersionId ? byId.get(row.currentVersionId) : undefined;
			const draft = !cur ? versions.filter((v) => v.actionId === row.id && v.status === "proposed").sort((a, b) => +b.createdAt - +a.createdAt)[0] : undefined;
			const m = cur?.manifest ?? draft?.manifest ?? null;
			const run = lastBy.get(row.id);
			return {
				id: row.id,
				workspaceId: row.workspaceId,
				slug: row.slug,
				kind: m?.kind ?? row.kind,
				title: row.title,
				description: m?.description ?? "",
				draft: !row.liveAt,
				draftBy: !row.liveAt ? row.draftBy : null,
				draftBranch: row.draftBranch,
				version: cur ? versionRef(cur) : draft ? versionRef(draft) : null,
				stepCount: m?.steps.length ?? 0,
				agentSteps: m?.steps.filter((s) => s.kind === "agent").length ?? 0,
				approvals: m?.steps.filter((s) => s.kind === "approval").length ?? 0,
				triggers: m?.triggers ?? [],
				inputs: m?.inputs ?? [],
				lastRun: run ? { id: run.id, number: run.number, status: run.status, label: run.label, at: (run.finishedAt ?? run.startedAt ?? run.createdAt).toISOString(), waitingLabel: run.waitingLabel } : null,
				runCount: countBy.get(row.id) ?? 0,
				toolName: row.toolName,
				toolEnabled: row.toolEnabled,
				toolAccess: row.toolAccess,
				pausedAt: row.pausedAt?.toISOString() ?? null,
				archivedAt: row.archivedAt?.toISOString() ?? null,
				createdAt: row.createdAt.toISOString(),
			};
		});
	}

	async detail(row: ActionRow, canEdit: boolean): Promise<ActionDetail> {
		const [summary] = await this.summaries([row]);
		const cur = await this.current(row);
		const draft = await this.draftVersion(row);
		return {
			...summary!,
			manifest: cur?.manifest ?? null,
			draftManifest: draft?.manifest ?? null,
			toolDescription: row.toolDescription || cur?.manifest?.tool?.description || cur?.manifest?.description || "",
			toolProjects: row.toolProjects,
			chatId: row.chatId,
			canEdit,
		};
	}

	private async freeSlug(workspaceId: string, wanted: string): Promise<string> {
		const taken = new Set((await this.deps.db.select({ slug: action.slug }).from(action).where(eq(action.workspaceId, workspaceId))).map((r) => r.slug));
		if (!taken.has(wanted)) return wanted;
		for (let i = 2; ; i++) if (!taken.has(`${wanted}-${i}`)) return `${wanted}-${i}`;
	}

	private async freeToolName(workspaceId: string, wanted: string): Promise<string> {
		const taken = new Set((await this.deps.db.select({ t: action.toolName }).from(action).where(eq(action.workspaceId, workspaceId))).map((r) => r.t));
		if (!taken.has(wanted)) return wanted;
		for (let i = 2; ; i++) if (!taken.has(`${wanted}_${i}`)) return `${wanted}_${i}`;
	}

	/** Refuses an agent's change when the workspace does not let agents create and change actions. */
	async assertAgentsMayEdit(workspaceId: string, by: ActionAuthor): Promise<void> {
		if (!by.agent) return;
		const s = await this.settings(workspaceId);
		if (!s.agentsMayEdit) throw new RequestError(403, "agents_may_not_edit", "Agents may not create or change actions in this workspace (Workspace settings › Actions). Ask a person to do it.");
	}

	/** A new action: a draft whose first version is a proposal on `draft/<slug>`, until someone applies it. */
	async create(ws: { id: string; orgId: string }, body: CreateActionBody, by: ActionAuthor, from?: string): Promise<ActionRow> {
		await this.assertAgentsMayEdit(ws.id, by);
		const slug = await this.freeSlug(ws.id, body.slug ?? actionSlug(body.title));
		const files: ActionFileWrite[] = [...body.files];
		if (!from && !files.some((f) => f.path === "action.yaml")) files.push({ path: "action.yaml", content: starterManifest(body.title, body.kind, body.describe) });
		if (!from && !files.some((f) => f.path !== "action.yaml")) files.push({ path: "run.sh", content: "#!/usr/bin/env bash\nset -euo pipefail\n# Write the steps of this action here. Inputs: $YARD_INPUTS (JSON), INPUT_<NAME> variables.\necho \"Nothing to do yet\"\n" });
		const runnerId = await this.runnerOf(ws.id);
		if (body.runnerId) {
			const [r] = await this.deps.db.select({ orgId: runner.orgId }).from(runner).where(eq(runner.id, body.runnerId));
			if (!r || r.orgId !== ws.orgId) throw new RequestError(404, "runner_not_found", "There is no such computer in this organization.");
		}
		const [row] = await this.deps.db
			.insert(action)
			.values({ runnerId: body.runnerId ?? null, orgId: ws.orgId, workspaceId: ws.id, slug, kind: body.kind, title: body.title, toolName: await this.freeToolName(ws.id, defaultToolName(slug)), liveAt: null, draftBy: by.agent ?? null, draftBranch: `draft/${slug}`, containerId: by.containerId ?? null, chatId: by.chatId ?? null, createdBy: by.userId })
			.returning();
		try {
			await this.propose(row!, { branch: `draft/${slug}`, ...(from ? { from } : { writes: files }), summary: "First version", by }, runnerId);
		} catch (err) {
			await this.deps.db.delete(action).where(eq(action.id, row!.id));
			throw err;
		}
		this.changed(ws.id, row!.id);
		return row!;
	}

	async patch(row: ActionRow, body: PatchActionBody): Promise<ActionRow> {
		const values: Partial<typeof action.$inferInsert> = {};
		if (body.title !== undefined) values.title = body.title;
		if (body.toolEnabled !== undefined) values.toolEnabled = body.toolEnabled;
		if (body.toolDescription !== undefined) values.toolDescription = body.toolDescription;
		if (body.toolAccess !== undefined) values.toolAccess = body.toolAccess;
		if (body.toolProjects !== undefined) values.toolProjects = body.toolProjects;
		if (body.toolName !== undefined && body.toolName !== row.toolName) {
			const [taken] = await this.deps.db.select({ id: action.id }).from(action).where(and(eq(action.workspaceId, row.workspaceId), eq(action.toolName, body.toolName)));
			if (taken) throw new RequestError(409, "tool_name_taken", `Another action is called ${body.toolName} as a tool.`);
			values.toolName = body.toolName;
		}
		const [updated] = await this.deps.db.update(action).set(values).where(eq(action.id, row.id)).returning();
		this.changed(row.workspaceId, row.id);
		return updated!;
	}

	async setPaused(row: ActionRow, paused: boolean): Promise<ActionRow> {
		const [updated] = await this.deps.db.update(action).set({ pausedAt: paused ? new Date() : null }).where(eq(action.id, row.id)).returning();
		this.changed(row.workspaceId, row.id);
		return updated!;
	}

	/** Archived: hidden from the list and its triggers stop; its files and runs stay. */
	async setArchived(row: ActionRow, archived: boolean): Promise<ActionRow> {
		const [updated] = await this.deps.db.update(action).set({ archivedAt: archived ? new Date() : null }).where(eq(action.id, row.id)).returning();
		this.changed(row.workspaceId, row.id);
		return updated!;
	}

	/** Removes the action's folder from the actions branch (a commit) and its rows, runs included. */
	async remove(row: ActionRow, by: ActionAuthor): Promise<void> {
		if (row.liveAt) {
			const author = await this.authorOf(by);
			try {
				await this.git(row.workspaceId, { op: "apply", slug: row.slug, ref: EMPTY_TREE_REF, message: `Delete ${row.title}`, author });
			} catch {
				// The runner is away: the rows go; the folder stays in history and on disk until the next change.
			}
		}
		await this.deps.db.delete(action).where(eq(action.id, row.id));
		this.changed(row.workspaceId, row.id);
		void this.push(row.workspaceId);
	}

	async duplicate(row: ActionRow, by: ActionAuthor): Promise<ActionRow> {
		const cur = await this.current(row);
		const ref = cur?.commitSha ?? (await this.draftVersion(row))?.commitSha;
		if (!ref) throw new RequestError(409, "nothing_to_copy", "This action has no version to copy yet.");
		const [ws] = await this.deps.db.select({ id: workspace.id, orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		const listed = await this.git(row.workspaceId, { op: "list", ref, slug: row.slug });
		const files: ActionFileWrite[] = [];
		for (const f of listed.files) {
			const read = await this.git(row.workspaceId, { op: "read", ref, slug: row.slug, path: f.path });
			if (read.content !== null) files.push({ path: f.path, content: read.content });
		}
		const title = `${row.title} (copy)`;
		return this.create(ws!, { title, kind: row.kind, files: files.map((f) => (f.path === "action.yaml" && f.content ? { ...f, content: f.content.replace(/^title:.*$/m, `title: ${JSON.stringify(title)}`) } : f)) }, by);
	}

	// Tools -------------------------------------------------------------------

	/**
	 * Whether an agent working for a project or a chat may call this action as a tool: it is live and switched on as a
	 * tool, and "Who may call it" lets that project in. A chat it was dropped into may call it whatever those say.
	 */
	callableBy(row: ActionRow, from: { containerId?: string | null; chatId?: string | null }): boolean {
		if (!row.liveAt || row.archivedAt || !row.currentVersionId) return false;
		if (from.chatId && row.toolChats.includes(from.chatId)) return true;
		if (!row.toolEnabled) return false;
		if (row.toolAccess === "people") return false;
		if (row.toolAccess === "projects") return !!from.containerId && row.toolProjects.includes(from.containerId);
		return true;
	}

	/** The actions an agent of that project or chat may call, as tools with their parameters. */
	async toolsFor(workspaceId: string, from: { containerId?: string | null; chatId?: string | null }): Promise<ActionToolSpec[]> {
		const rows = (await this.deps.db.select().from(action).where(and(eq(action.workspaceId, workspaceId), isNull(action.archivedAt)))).filter((r) => this.callableBy(r, from));
		const out: ActionToolSpec[] = [];
		for (const row of rows) {
			const m = (await this.current(row))?.manifest;
			if (!m) continue;
			out.push({ actionId: row.id, name: row.toolName, title: row.title, description: row.toolDescription || m.tool?.description || m.description || row.title, params: toolParams(m), returns: m.outputs, scriptOnly: !m.steps.some((s) => s.kind === "agent"), approvals: m.steps.filter((s) => s.kind === "approval").length });
		}
		return out;
	}

	/** A chat was given the action (dropped into its composer): its agent may call it as a tool. */
	async giveToChat(row: ActionRow, chatId: string): Promise<void> {
		if (row.toolChats.includes(chatId)) return;
		await this.deps.db.update(action).set({ toolChats: [...row.toolChats, chatId].slice(-200) }).where(eq(action.id, row.id));
		this.changed(row.workspaceId, row.id);
	}

	// Versions ----------------------------------------------------------------

	async authorOf(by: ActionAuthor): Promise<{ name: string; email: string }> {
		const [u] = await this.deps.db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, by.userId));
		const name = by.agent ? `${by.agent} (for ${u?.name ?? "someone"})` : (u?.name ?? "Yard");
		return { name, email: u?.email ?? "actions@yard.invalid" };
	}

	/**
	 * A change to an action as a proposal: its folder (from an agent's working folder, or the current version with
	 * `writes`) committed on `branch`, compared with the current version, its `action.yaml` checked.
	 */
	async propose(row: ActionRow, input: { branch: string; from?: string; writes?: ActionFileWrite[]; summary?: string; fromRunId?: string; by: ActionAuthor }, runnerId?: string): Promise<VersionRow> {
		await this.assertAgentsMayEdit(row.workspaceId, input.by);
		if (!/^(draft|chat|edit|fix)\/[A-Za-z0-9._\-/]{1,150}$/.test(input.branch)) throw new RequestError(400, "invalid_branch", "Proposals go on draft/…, chat/…, edit/… or fix/… branches.");
		const cur = await this.current(row);
		const settings = await this.settings(row.workspaceId);
		const author = await this.authorOf(input.by);
		const branchHead = await this.git(row.workspaceId, { op: "head", branch: input.branch }, runnerId);
		const base = branchHead.sha ?? cur?.commitSha ?? settings.branch;
		const snap = await this.git(row.workspaceId, { op: "snapshot", slug: row.slug, branch: input.branch, base, ...(input.from ? { from: input.from } : { writes: input.writes ?? [] }), message: input.summary ?? `Change ${row.title}`, author }, runnerId);
		return this.recordVersion(row, { branch: input.branch, sha: snap.sha, summary: input.summary ?? null, fromRunId: input.fromRunId, author: input.by }, runnerId);
	}

	/** A version row for the action's folder at `sha`: its manifest, its problems and what changed against the current one. */
	async recordVersion(row: ActionRow, input: { branch: string; sha: string; summary: string | null; fromRunId?: string; author: ActionAuthor }, runnerId?: string): Promise<VersionRow> {
		const cur = await this.current(row);
		const read = await this.git(row.workspaceId, { op: "read", ref: input.sha, slug: row.slug, path: "action.yaml" }, runnerId);
		const { manifest, problems } = parseManifest(read.content);
		const diff = await this.git(row.workspaceId, { op: "diff", base: cur?.commitSha ?? null, head: input.sha, slug: row.slug }, runnerId);
		// A newer proposal on the same branch replaces the older one.
		await this.deps.db.update(actionVersion).set({ status: "discarded" }).where(and(eq(actionVersion.actionId, row.id), eq(actionVersion.branch, input.branch), eq(actionVersion.status, "proposed")));
		const [version] = await this.deps.db
			.insert(actionVersion)
			.values({ workspaceId: row.workspaceId, actionId: row.id, status: "proposed", branch: input.branch, commitSha: input.sha, manifest, problems, summary: input.summary, filesChanged: diff.files, byUserId: input.author.userId, byAgent: input.author.agent ?? null, chatId: input.author.chatId ?? null, fromRunId: input.fromRunId ?? null })
			.returning();
		if (!row.liveAt && manifest && manifest.title !== row.title) await this.deps.db.update(action).set({ title: manifest.title, kind: manifest.kind }).where(eq(action.id, row.id));
		this.changed(row.workspaceId, row.id);
		void this.push(row.workspaceId, [input.branch].filter((b) => !b.startsWith("refs/")));
		return version!;
	}

	/**
	 * Applies a proposal: its folder lands on the actions branch as one commit, and it becomes the next numbered
	 * version. Runs already started keep the version they started on. A manifest with problems is refused, naming them.
	 */
	async apply(version: VersionRow, userId: string): Promise<VersionRow> {
		if (version.status !== "proposed") throw new RequestError(409, "not_proposed", "Only a proposed version can be applied.");
		if (version.problems.length || !version.manifest) throw new RequestError(409, "invalid_manifest", `action.yaml has problems: ${version.problems.join("; ")}`);
		const row = await this.byId(version.actionId);
		if (!row) throw actionNotFound();
		const author = await this.authorOf({ userId });
		const applied = await this.git(row.workspaceId, { op: "apply", slug: row.slug, ref: version.commitSha, message: version.summary ?? `Update ${row.title}`, author });
		const manifest = version.manifest;
		const updated = await this.deps.db.transaction(async (tx) => {
			const [{ n } = { n: 0 }] = await tx.select({ n: max(actionVersion.number) }).from(actionVersion).where(eq(actionVersion.actionId, row.id));
			const [v] = await tx
				.update(actionVersion)
				.set({ status: "applied", number: (n ?? 0) + 1, commitSha: applied.sha, appliedBy: userId, appliedAt: new Date() })
				.where(eq(actionVersion.id, version.id))
				.returning();
			await tx
				.update(action)
				.set({ currentVersionId: v!.id, title: manifest.title, kind: manifest.kind, liveAt: row.liveAt ?? new Date(), draftBy: null, draftBranch: null, ...(manifest.tool?.name && manifest.tool.name !== row.toolName ? {} : {}) })
				.where(eq(action.id, row.id));
			return v!;
		});
		await this.triggers.sync({ ...row, currentVersionId: updated.id }, manifest);
		this.changed(row.workspaceId, row.id);
		void this.push(row.workspaceId);
		return updated;
	}

	async discard(version: VersionRow): Promise<void> {
		if (version.status !== "proposed") throw new RequestError(409, "not_proposed", "Only a proposed version can be discarded.");
		await this.deps.db.update(actionVersion).set({ status: "discarded" }).where(eq(actionVersion.id, version.id));
		this.changed(version.workspaceId, version.actionId);
	}

	async versions(row: ActionRow): Promise<ActionVersion[]> {
		const rows = await this.deps.db.select().from(actionVersion).where(eq(actionVersion.actionId, row.id)).orderBy(desc(actionVersion.createdAt));
		return this.toVersions(rows);
	}

	async toVersions(rows: VersionRow[]): Promise<ActionVersion[]> {
		const ids = [...new Set(rows.map((r) => r.byUserId).filter((x): x is string => !!x))];
		const names = new Map(ids.length ? (await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))).map((u) => [u.id, u.name]) : []);
		return rows.map((v) => ({
			id: v.id,
			actionId: v.actionId,
			number: v.number,
			status: v.status,
			branch: v.branch,
			commitSha: v.commitSha,
			summary: v.summary,
			filesChanged: v.filesChanged,
			byUserName: v.byUserId ? (names.get(v.byUserId) ?? null) : null,
			byAgent: v.byAgent,
			chatId: v.chatId,
			fromRunId: v.fromRunId,
			testRunId: v.testRunId,
			appliedBy: v.appliedBy,
			createdAt: v.createdAt.toISOString(),
			problems: v.problems,
		}));
	}

	async diffOf(version: VersionRow): Promise<string> {
		const row = await this.byId(version.actionId);
		if (!row) throw actionNotFound();
		const base = version.status === "applied" ? await this.previousApplied(version) : await this.current(row);
		const d = await this.git(row.workspaceId, { op: "diff", base: base?.commitSha ?? null, head: version.commitSha, slug: row.slug });
		return d.patch;
	}

	private async previousApplied(version: VersionRow): Promise<VersionRow | null> {
		if (!version.number || version.number <= 1) return null;
		const [v] = await this.deps.db.select().from(actionVersion).where(and(eq(actionVersion.actionId, version.actionId), eq(actionVersion.number, version.number - 1)));
		return v ?? null;
	}

	/** Where links to a workspace's actions start: `/<org>/w/<workspace>/actions`. */
	async baseHref(workspaceId: string): Promise<string> {
		const [place] = await this.deps.db.select({ ws: workspace.slug, org: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, workspaceId));
		return place ? actionsHref(place.org, place.ws) : "/";
	}
}

/** Git's empty tree: applying it removes an action's folder. */
const EMPTY_TREE_REF = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const versionRef = (v: VersionRow) => ({ id: v.id, number: v.number, commitSha: v.commitSha, summary: v.summary, createdAt: (v.appliedAt ?? v.createdAt).toISOString() });

export const outdated = () => new RequestError(409, "runner_outdated", `This workspace's computer is too old to run actions: update the computer (${ACTIONS_RUNNER_VERSION} or newer).`);

export type { ActionTrigger };
