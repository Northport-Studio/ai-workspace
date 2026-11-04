/**
 * A goal's apps (the Apps tab, spec Phase 8): the apps of its repositories as the workspace runs them, the app changes
 * its agents proposed that wait, each as a diff against the config that applies now, and the secrets that need a value.
 * On autopilot (and when "App changes" is not always asked) the turn's proposals are saved without a person, except
 * those that bring a secret only a person can type: they wait, and the person is told.
 *
 * No secret value is read here: a proposal's secrets are names, and which variables "need a value" comes from the
 * env view, which leaves secret values out.
 */
import { goalHref, RequestError } from "@yard/shared";
import type { ChatAction, GoalAppProposal, GoalApps } from "@yard/shared/contract";
import { and, desc, eq, sql } from "drizzle-orm";
import { chatMessage, containerRepo, org, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ChatRow, TurnEnd } from "../chat/engine.ts";
import { type ConfigOwner, configsChanged, saveConfig } from "../apps/configs.ts";
import { saveProposedSecrets } from "../apps/env.ts";
import { layerRows, mergeLayers } from "../apps/resolve.ts";
import { notify, subjects } from "../notify.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { appConfigDiff } from "./app-diff.ts";
import type { GoalRow, Goals } from "./goals.ts";

type AppAction = Extract<ChatAction, { kind: "app" }>;

/** Reads the `app` action at `index` of an agent message; null when it is not one. */
async function actionAt(deps: AppDeps, messageId: string, index: number): Promise<AppAction | null> {
	const [m] = await deps.db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.id, messageId));
	const action = m?.meta?.actions?.[index];
	return action?.kind === "app" ? action : null;
}

/** The Apps tab of a goal. */
export async function goalApps(deps: AppDeps, goals: Goals, row: GoalRow, ws: WorkspaceRow): Promise<GoalApps> {
	const { db, apps } = deps;
	const repoRows = row.repos.length ? await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id)) : [];
	const repos = row.repos.flatMap((r) => repoRows.filter((x) => x.id === r.repoId).map((x) => x.slug));
	const view = await apps.workspaceView(ws);
	const mine = view.apps.filter((a) => repos.length === 0 || repos.includes(a.repo));

	const proposals = await appProposals(deps, goals, row, ws);

	// Secrets without a value: those the env view finds on the apps, and those the waiting proposals would add.
	const secretsNeeded: { app: string; name: string }[] = [];
	const need = (app: string, name: string) => {
		if (!secretsNeeded.some((s) => s.app === app && s.name === name)) secretsNeeded.push({ app, name });
	};
	for (const app of mine.filter((a) => a.envIssues > 0)) {
		const env = await apps.envView({ workspace: ws }, { repo: app.repo, name: app.name }).catch(() => null);
		for (const v of env?.vars ?? []) if (v.status === "needs-value") need(`${app.repo}/${app.name}`, v.name);
	}
	for (const p of await goals.pendingApps(row)) {
		const action = await actionAt(deps, p.messageId, p.index);
		for (const s of action?.secrets ?? []) if (!s.generate) need(`${action!.repo}/${action!.name}`, s.name);
	}

	return { repos, apps: mine, runsOn: view.runsOn ? { name: view.runsOn.name, domain: view.runsOn.domain, online: view.runsOn.online } : null, proposals, secretsNeeded };
}

/** The app changes waiting, each against what applies where it would be saved (a project, or the workspace). */
export async function appProposals(deps: AppDeps, goals: Goals, row: GoalRow, ws: WorkspaceRow): Promise<GoalAppProposal[]> {
	const { db } = deps;
	const proposals: GoalAppProposal[] = [];
	const merged = new Map<string, ReturnType<typeof mergeLayers>["apps"]>();
	for (const p of await goals.pendingApps(row)) {
		const action = await actionAt(deps, p.messageId, p.index);
		if (!action) continue;
		const key = p.containerId ?? "";
		if (!merged.has(key)) {
			const ids = (await db.select({ id: workspaceRepo.repoId }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, ws.id))).map((r) => r.id);
			merged.set(key, mergeLayers(await layerRows(db, { orgId: ws.orgId, workspaceId: ws.id, containerId: p.containerId, repoIds: ids })).apps);
		}
		const [found] = await db.select({ id: repo.id }).from(repo).where(and(eq(repo.orgId, ws.orgId), eq(repo.slug, action.repo)));
		const current = merged.get(key)!.find((a) => a.repoId === found?.id && a.name === action.name)?.spec ?? null;
		const diff = appConfigDiff(current, action.spec);
		proposals.push({
			chatId: p.chatId,
			messageId: p.messageId,
			index: p.index,
			containerId: p.containerId,
			stage: null,
			repo: action.repo,
			name: action.name,
			kind: diff.kind,
			why: action.why ?? null,
			lines: diff.lines,
			spec: action.spec,
			secrets: (action.secrets ?? []).map((s) => s.name),
		});
	}
	return proposals;
}

/**
 * Autopilot for app changes: at the end of a turn of the goal's chat or of one of its projects' chats, when the goal is on
 * autopilot and does not always ask about apps, the turn's waiting app proposals are saved as a person's Apply would
 * (a project's to that project, the goal chat's to the workspace). A proposal that brings a secret without a generator
 * (or any secret, when the goal always asks about new secrets) waits, and the goal's owner is asked to set it.
 */
export async function autopilotApps(deps: AppDeps, goals: Goals, end: TurnEnd): Promise<void> {
	if (end.continues || end.held || !end.ok) return;
	const { db } = deps;
	const chatRow = end.chat;
	const row = chatRow.containerId ? await goals.ofContainer(chatRow.containerId) : await goals.ofChat(chatRow);
	if (!row || row.autonomy !== "autopilot" || row.state === "paused" || row.closedAt) return;
	if (row.alwaysAsk.some((a) => a.kind === "apps")) return;
	const asksSecrets = row.alwaysAsk.some((a) => a.kind === "secrets");
	const messages = await db
		.select({ id: chatMessage.id, meta: chatMessage.meta })
		.from(chatMessage)
		.where(and(eq(chatMessage.chatId, chatRow.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->>'turnId' = ${end.turnId}`))
		.orderBy(desc(chatMessage.seq));
	const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
	if (!ws) return;
	for (const m of messages) {
		const saved = new Set((m.meta?.appsSaved ?? []).map((s) => s.index));
		const skipped = new Set(m.meta?.appsSkipped ?? []);
		for (const [index, action] of (m.meta?.actions ?? []).entries()) {
			if (action.kind !== "app" || saved.has(index) || skipped.has(index)) continue;
			const typed = (action.secrets ?? []).filter((s) => !s.generate);
			if (typed.length || (asksSecrets && action.secrets?.length)) {
				for (const s of typed) await askForSecret(deps, row, ws, `${action.repo}/${action.name}`, s.name);
				continue;
			}
			await applyProposal(deps, chatRow, ws, m.id, index, action, end.userId).catch((err) => console.error(JSON.stringify({ tag: "goal_autopilot_app_failed", goalId: row.id, messageId: m.id, index, error: String(err) })));
		}
	}
}

/** Saves one app proposal as the confirm route does: its config, its secrets (generated ones sealed here), the card marked saved. */
async function applyProposal(deps: AppDeps, chatRow: ChatRow, ws: WorkspaceRow, messageId: string, index: number, action: AppAction, userId: string): Promise<void> {
	const { db, apps, chats } = deps;
	let owner: ConfigOwner;
	let found: { id: string } | undefined;
	if (chatRow.containerId) {
		[found] = await db.select({ id: repo.id }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, chatRow.containerId), eq(repo.slug, action.repo)));
		owner = { scope: "container", orgId: ws.orgId, workspaceId: ws.id, containerId: chatRow.containerId };
	} else {
		[found] = await db.select({ id: repo.id }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(repo.slug, action.repo)));
		owner = { scope: "workspace", orgId: ws.orgId, workspaceId: ws.id };
	}
	const repoId = found?.id;
	if (!repoId) throw new RequestError(404, "repo_not_found");
	await saveConfig(db, owner, repoId, action.name, action.spec, userId);
	await saveProposedSecrets(deps, { orgId: ws.orgId, workspaceId: ws.id, containerId: owner.scope === "container" ? owner.containerId : null }, { repoId, name: action.name }, action.secrets ?? [], userId);
	configsChanged(apps, owner);
	await chats.appRecorded(chatRow, messageId, {
		saved: { index, layer: owner.scope === "container" ? "project" : "workspace", containerId: owner.scope === "container" ? owner.containerId : null, name: action.name, savedBy: userId, at: new Date().toISOString() },
	});
}

/** A `needs_input` notification for a secret only a person can set, to whoever set the goal. */
async function askForSecret(deps: AppDeps, row: GoalRow, ws: WorkspaceRow, app: string, name: string): Promise<void> {
	if (!row.createdBy) return;
	const [place] = await deps.db.select({ org: org.slug }).from(org).where(eq(org.id, ws.orgId));
	const href = place ? goalHref(place.org, ws.slug, row.id, { tab: "apps" }) : "/app";
	await notify(deps, { userId: row.createdBy, workspaceId: ws.id, kind: "needs_input", title: `“${row.title}” needs a secret`, body: `${name} for ${app} needs a value: the app can't start without it.`, href, email: "agent_input", subject: subjects.goalSecret(row.id, name) });
}

