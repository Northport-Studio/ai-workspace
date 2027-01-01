/**
 * The permission prompt of remote runs (docs/runner.md → Remote runs, "Asking first"): before anything reaches another
 * computer, the computer's owner, or whoever allowed it in the workspace, sees what would run there (the computer,
 * the command, the files sent, what comes back, the time limit) and answers Run once, Always for this project, Always
 * on this computer, or Deny. Each answer is a `remote_run_decision` row; the two "Always" answers stand for later runs
 * until they are revoked (Machines › Remote runs).
 *
 * This file holds what the prompt is made of and who answers it; `RemoteRuns` (remote-runs.ts) holds the run.
 */
import { formatBytes, REMOTE_APPROVAL_MINUTES, REMOTE_PREVIEW_FILES, REMOTE_RUN_CHOICE_LABEL, type RemoteRunChoice, type RemoteRunPreview, RemoteRunChoice as Choice } from "@yard/shared";
import type { RemoteRunGrant } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { container, org, remoteRunDecision, runner, user, workspace, workspaceRunner } from "../db/schema/index.ts";
import { registerOfferHandler } from "./inbox/offers.ts";
import { proposal, settleSubject } from "./inbox/produce.ts";

type DecisionRow = typeof remoteRunDecision.$inferSelect;

/** The Inbox thread of a run's prompt is found and settled by this key. */
export const promptKey = (runId: string) => `remote_run:${runId}`;

/**
 * The `needKey` of a `remote_run` row that is a live agent session's permission prompt (`yard agent call --computer`)
 * rather than a command: it asks and is answered like a run, then ends `passed` (allowed) or `cancelled`, and is not
 * listed with the project's runs.
 */
export const SESSION_NEED_KEY = "session";

/** How long a live agent session's turn may run, unless the project's `[runs] max_minutes` is lower. */
export const REMOTE_SESSION_DEFAULT_MINUTES = 120;

/** The choices in the order the prompt offers them (Deny before the wider "Always": the Inbox row shows three). */
export const PROMPT_CHOICES: RemoteRunChoice[] = ["once", "project", "deny", "computer"];

/** `Run once` → `once`: the Inbox answers with the label it showed. */
export function choiceOfLabel(label: string): RemoteRunChoice | null {
	const found = (Object.entries(REMOTE_RUN_CHOICE_LABEL) as [RemoteRunChoice, string][]).find(([, l]) => l === label);
	if (found) return found[0];
	const parsed = Choice.safeParse(label);
	return parsed.success ? parsed.data : null;
}

/**
 * Who may answer a run on `runnerId` for workspace `workspaceId`: the computer's owner and whoever allowed it there.
 * With neither known (an org runner allowed before `added_by` was kept), the person who started the run.
 */
export async function approversOf(deps: Pick<AppDeps, "db">, workspaceId: string, runnerId: string, startedBy: string | null): Promise<string[]> {
	const [r] = await deps.db.select({ ownerId: runner.ownerId }).from(runner).where(eq(runner.id, runnerId));
	const [a] = await deps.db.select({ addedBy: workspaceRunner.addedBy }).from(workspaceRunner).where(and(eq(workspaceRunner.workspaceId, workspaceId), eq(workspaceRunner.runnerId, runnerId)));
	const ids = [r?.ownerId, a?.addedBy].filter((x): x is string => !!x);
	if (!ids.length && startedBy) ids.push(startedBy);
	return [...new Set(ids)];
}

/** A standing answer that covers a run of this project on this runner: "Always for this project" or "Always on this computer". */
export async function standingGrant(deps: Pick<AppDeps, "db">, workspaceId: string, containerId: string, runnerId: string): Promise<DecisionRow | null> {
	const [row] = await deps.db
		.select()
		.from(remoteRunDecision)
		.where(
			and(
				eq(remoteRunDecision.workspaceId, workspaceId),
				eq(remoteRunDecision.runnerId, runnerId),
				isNull(remoteRunDecision.revokedAt),
				or(and(eq(remoteRunDecision.choice, "project"), eq(remoteRunDecision.containerId, containerId)), eq(remoteRunDecision.choice, "computer")),
			),
		)
		.orderBy(desc(remoteRunDecision.createdAt))
		.limit(1);
	return row ?? null;
}

/** One line of the record: the command(s) and what was sent. */
export function summaryOf(p: RemoteRunPreview): string {
	const what = p.session ? `agent session: ${p.session.agent}${p.session.model ? ` (${p.session.model})` : ""}: ${p.session.task}` : p.probe ? "probe" : p.commands.join(" ; ");
	return `${what.slice(0, 300)} · ${p.files.count} files, ${formatBytes(p.files.bytes)}`;
}

/** What the prompt says in words: the Inbox thread's body and the desktop notification's text. */
export function promptText(p: RemoteRunPreview): string {
	const s = p.session;
	const lines = [
		`${p.requestedBy?.name ?? "Someone"} wants to run ${s ? `an agent session (${s.agent})` : p.probe ? "a probe" : "a command"} on ${p.computer.name} for ${p.project.title} (${p.workspace.name}).`,
		...(s ? [`Agent: ${s.agent}${s.model ? `, model ${s.model}` : ""}. It runs commands of its own choosing there, in a folder of this session's own.`, `Task: ${s.task}`] : p.probe ? ["Probe: checks the system and takes a screenshot; no files are sent."] : p.commands.map((c) => `$ ${c}`)),
		...(p.probe ? [] : [`Files sent: ${p.files.count} (${formatBytes(p.files.bytes)}) from ${p.files.repos.map((r) => r.repo).join(", ") || "no repository"}.`]),
		`Comes back: ${p.returns}`,
		`Time limit: ${p.timeoutMinutes} minutes. Unanswered, it is cancelled at ${new Date(p.expiresAt).toISOString().slice(11, 16)} UTC.`,
	];
	return lines.join("\n");
}

/** The preview the prompt shows, from the run and what packing its worktrees found. */
export function buildPreview(input: {
	runId: string;
	computer: { id: string; name: string };
	project: { id: string; title: string };
	workspace: { id: string; name: string };
	requestedBy: { id: string | null; name: string } | null;
	command: string;
	probe: boolean;
	sources: { repo: string; sha: string; fileCount?: number; fileBytes?: number; size: number; files?: { path: string; size: number }[] }[];
	maxOutputBytes: number;
	timeoutMinutes: number;
	/** A live agent session rather than a command: what it shows of the agent and its task. */
	session?: { chatId: string; agentId: string; agent: string; model: string | null; task: string };
	now?: Date;
}): RemoteRunPreview {
	const now = input.now ?? new Date();
	const list: { path: string; size: number }[] = [];
	let count = 0;
	let bytes = 0;
	let truncated = false;
	for (const s of input.sources) {
		const files = s.files ?? [];
		count += s.fileCount ?? files.length;
		bytes += s.fileBytes ?? s.size;
		if ((s.fileCount ?? files.length) > files.length) truncated = true;
		for (const f of files) {
			if (list.length >= REMOTE_PREVIEW_FILES) {
				truncated = true;
				break;
			}
			list.push({ path: `${s.repo}/${f.path}`.slice(0, 1100), size: f.size });
		}
	}
	return {
		runId: input.runId,
		computer: input.computer,
		project: input.project,
		workspace: input.workspace,
		requestedBy: input.requestedBy,
		commands: input.probe || input.session ? [] : input.command.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 50),
		probe: input.probe,
		files: { count, bytes, list, truncated, repos: input.sources.map((s) => ({ repo: s.repo, sha: s.sha, count: s.fileCount ?? (s.files ?? []).length, bytes: s.fileBytes ?? s.size })) },
		returns: input.session
			? `the agent's replies and what it did, in its chat; the session's folder stays on ${input.computer.name} for review, and nothing it changes reaches the project by itself.`
			: `the log, and the files the command writes to $YARD_OUT (up to ${formatBytes(input.maxOutputBytes)}), into the project's .yard/remote/${input.runId}/; PNGs also go to .yard/screenshots/. Nothing else on ${input.computer.name} is read.`,
		maxOutputBytes: input.maxOutputBytes,
		timeoutMinutes: input.timeoutMinutes,
		expiresAt: new Date(now.getTime() + REMOTE_APPROVAL_MINUTES * 60_000).toISOString(),
		...(input.session ? { session: { ...input.session, agent: input.session.agent.slice(0, 200), model: input.session.model?.slice(0, 200) ?? null, task: input.session.task.slice(0, 4000) } } : {}),
	};
}

/** The prompt in each approver's Inbox, with the choices as its answer buttons. */
export async function postPrompt(deps: AppDeps, p: RemoteRunPreview, approvers: string[]): Promise<void> {
	const [o] = await deps.db.select({ slug: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, p.workspace.id));
	const href = `/${o?.slug ?? ""}/settings/machines?remote=${p.runId}`;
	await proposal(deps, approvers, { projectId: p.workspace.id, title: p.session ? `Agent session on ${p.computer.name}? ${p.session.agent}: ${p.session.task.split("\n")[0]!.slice(0, 80)}` : `Run on ${p.computer.name}? ${p.probe ? "Probe" : (p.commands[0] ?? "").slice(0, 80)}`, body: promptText(p), href, subjectKey: promptKey(p.runId) }, [
		{ id: "decide", kind: "answer", label: "Remote run", options: PROMPT_CHOICES.map((c) => REMOTE_RUN_CHOICE_LABEL[c]), ref: promptKey(p.runId) },
	]);
}

/** The prompt was answered or the run ended: its Inbox threads settle. */
export const settlePrompt = (deps: AppDeps, runId: string) => settleSubject(deps, promptKey(runId));

/** Answering from the Inbox thread decides the run, as the person who pressed it. */
export function installPromptOffers(deps: AppDeps): void {
	registerOfferHandler(
		"answer",
		async (ctx) => {
			const choice = choiceOfLabel(ctx.answer ?? "");
			if (!choice) return;
			await deps.remoteRuns.decide((ctx.offer.ref ?? "").slice("remote_run:".length), choice, { userId: ctx.userId, via: "inbox" });
			return REMOTE_RUN_CHOICE_LABEL[choice];
		},
		"remote_run",
	);
}

/** The standing answers on the runners of an org the caller may revoke (they gave it, own the runner, or allowed it). */
export async function grantsFor(deps: Pick<AppDeps, "db">, orgId: string, userId: string): Promise<RemoteRunGrant[]> {
	const rows = await deps.db
		.select({ d: remoteRunDecision, wsName: workspace.name, title: container.title, ownerId: runner.ownerId, by: user.name })
		.from(remoteRunDecision)
		.innerJoin(workspace, eq(workspace.id, remoteRunDecision.workspaceId))
		.leftJoin(container, eq(container.id, remoteRunDecision.containerId))
		.leftJoin(runner, eq(runner.id, remoteRunDecision.runnerId))
		.leftJoin(user, eq(user.id, remoteRunDecision.decidedBy))
		.where(and(eq(workspace.orgId, orgId), isNull(remoteRunDecision.revokedAt), inArray(remoteRunDecision.choice, ["project", "computer"])))
		.orderBy(desc(remoteRunDecision.createdAt));
	const out: RemoteRunGrant[] = [];
	for (const { d, wsName, title, ownerId, by } of rows) {
		if (d.decidedBy !== userId && ownerId !== userId && !(d.runnerId && (await approversOf(deps, d.workspaceId, d.runnerId, null)).includes(userId))) continue;
		out.push({ id: d.id, runnerId: d.runnerId, runnerName: d.runnerName, workspaceId: d.workspaceId, workspaceName: wsName, containerId: d.choice === "project" ? d.containerId : null, containerTitle: d.choice === "project" ? (title ?? null) : null, choice: d.choice as "project" | "computer", by: by ?? null, createdAt: d.createdAt.toISOString() });
	}
	return out;
}
