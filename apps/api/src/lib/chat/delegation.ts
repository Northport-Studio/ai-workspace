import { canEditWorkspace, REMOTE_APPROVAL_MINUTES, RequestError } from "@yard/shared";
import type { ChatQuestion } from "@yard/shared/chat";
import type { AskSecondOpinionBody, ChatStepRun, RemoteSessionCard } from "@yard/shared/contract";
import type { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { chat, chatMessage, container, remoteRun, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { agentSlug } from "../crew.ts";
import { compareVersions } from "@yard/shared";
import { REMOTE_SESSION_RUNNER_VERSION } from "@yard/shared/protocol";
import type { ChatRemoteSession } from "../../db/schema/agent.ts";
import { type ChatRow, type TurnEnd } from "./engine.ts";
import { newCard, RemoteSessionCards } from "./remote-sessions.ts";

type UserRow = { id: string; name: string; email: string };
type WorkspaceRow = typeof workspace.$inferSelect;

/** How much of a child's last reply the parent is told. */
const REPORT_CHARS = 6_000;
/** A child that ended is reported to a `--wait` that asked this recently through that wait; past it, by waking the parent. */
const WAITER_FRESH_MS = 10_000;
const WAITER_GRACE_MS = 15_000;

/** A child as `yard crew status` and `crew.run` show it. */
export interface ChildReport {
	child: string;
	title: string;
	state: "running" | "awaiting_input" | "done" | "failed" | "stopped";
	questions: ChatQuestion[];
	reply: string | null;
}

/**
 * Agents working together beyond one chat: children started by an agent (`yard crew run`) or by a person (proposed
 * steps), and second opinions. A child is a chat of Yard's own under its parent. It gets only the task it was given,
 * runs on the account of the person whose turn or press started it, and picks its agent through the resolver.
 */
export class Delegation {
	/** When a `--wait` last asked about a child. */
	private readonly waiters = new Map<string, number>();
	/** Children whose end a `--wait` has read: there is nobody to wake. */
	private readonly delivered = new Set<string>();
	/** Writes to a message's steps, one at a time. */
	private readonly stepWrites = new Map<string, Promise<unknown>>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.chats.turnEnded.push((end) => this.onTurnEnd(end));
		// A child working on another computer: its card in the parent follows it live.
		new RemoteSessionCards(this.deps).install();
	}

	/** Who a child's first message comes from. Not by the parent's title: that is its first message, and a child gets only its task. */
	private async leadOf(parent: ChatRow) {
		return { ...(await this.deps.chats.describe(parent)), title: "the agent that started this" };
	}

	// ---- yard crew ---------------------------------------------------------------------

	/** How many levels of children are above this chat. */
	private async depthOf(row: ChatRow): Promise<number> {
		let depth = 0;
		let at: ChatRow | null = row;
		for (let i = 0; at?.parentChatId && i < 16; i++) {
			if (at.kind === "child") depth++;
			at = await this.deps.chats.byId(at.parentChatId);
		}
		return depth;
	}

	/** Children of this chat at work now: a turn runs or a message waits. */
	private async workingChildren(parent: ChatRow): Promise<number> {
		const children = (await this.deps.chats.childrenOf(parent.id)).filter((c) => c.kind === "child" && !c.closedAt);
		// One waiting for a computer's permission counts: it starts once allowed.
		const working = await Promise.all(children.map(async (c) => c.remoteSession?.permission?.state === "waiting" || (await this.deps.chats.working(c))));
		return working.filter(Boolean).length;
	}

	/** The chat a box session's turn runs in. Agent-only: refused outside a running turn. */
	private async turnChat(ref: string, kind: "turn" | "terminal"): Promise<ChatRow> {
		const running = kind === "turn" ? this.deps.chats.turnOf(ref) : null;
		const row = running ? await this.deps.chats.byId(running.chatId) : null;
		if (!row) throw new RequestError(400, "turn_only", "yard crew works in a running agent turn; in a terminal, start the work from the chat.");
		return row;
	}

	/** `yard crew run`: a child doing `task`, or the one a retry with the same key already made. */
	async run(ws: WorkspaceRow, role: Parameters<typeof canEditWorkspace>[0], me: UserRow, ref: string, kind: "turn" | "terminal", request: { rule: string; task: string; agent?: string; role?: string; key?: string }) {
		const { db, crew } = this.deps;
		if (!canEditWorkspace(role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot start work in it.");
		const parent = await this.turnChat(ref, kind);
		if (request.key) {
			const [existing] = await db.select().from(chat).where(and(eq(chat.parentChatId, parent.id), eq(chat.requestKey, request.key)));
			if (existing) return { ...(await this.report(existing)), existing: true };
		}
		const rule = await crew.rule(ws.id, request.rule, parent.containerId);
		if (!rule) throw new RequestError(404, "crew_rule_not_found", `There is no rule “${request.rule}” here. Your prompt lists the rules.`);
		let agentId: string | undefined;
		if (request.agent) {
			const wanted = agentSlug(request.agent);
			const agent = (await crew.agents(ws.id)).find((a) => rule.agentIds.includes(a.id) && (a.id === request.agent || agentSlug(a.name) === wanted));
			if (!agent) throw new RequestError(400, "agent_not_in_rule", `“${request.agent}” is not on the rule “${rule.name}”: choose from its list.`);
			agentId = agent.id;
		}
		const choice = { ruleId: rule.id, ...(agentId ? { agentId } : {}) };
		const text = request.role ? `You are working as: ${request.role}.\n\n${request.task}` : request.task;
		const title = (request.role ? `${request.role}: ${request.task}` : request.task).split("\n")[0]!.slice(0, 120);
		const made = await this.startChild(ws, parent, me, { choice, text, title, key: request.key });
		if ("existing" in made) return made;
		console.log(JSON.stringify({ tag: "crew_child_started", parent: parent.id, child: made.id, rule: rule.id, key: request.key ?? null }));
		return { ...(await this.report(made)), rule: rule.name, existing: false };
	}

	/**
	 * `yard agent call` (plan 10): that agent does the task in a child chat of this one, under its own name, and its being
	 * done wakes the caller as a child's does. An agent that needs a computer (its own `computer`, or `--computer`) gets
	 * the project's remote computer set to one that fits and is online, and is told to run there with `yard remote run`;
	 * when none is, 409 `no_computer` says so, for the lead to offer waiting or `--computer any`.
	 */
	async call(ws: WorkspaceRow, role: Parameters<typeof canEditWorkspace>[0], me: UserRow, ref: string, kind: "turn" | "terminal", request: { agent: string; task: string; computer?: string; key?: string }) {
		const { db, crew } = this.deps;
		if (!canEditWorkspace(role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot start work in it.");
		const parent = await this.turnChat(ref, kind);
		if (request.key) {
			const [existing] = await db.select().from(chat).where(and(eq(chat.parentChatId, parent.id), eq(chat.requestKey, request.key)));
			if (existing) return { ...(await this.report(existing)), existing: true };
		}
		const wanted = agentSlug(request.agent);
		const agent = (await crew.agents(ws.id)).find((a) => a.enabled && (a.id === request.agent || agentSlug(a.name) === wanted));
		if (!agent) throw new RequestError(404, "agent_not_found", `There is no agent “${request.agent}” here that is on. \`yard agent list\` lists them.`);
		const need = request.computer ?? agent.computer;
		let text = request.task;
		let computer: string | null = null;
		let remote: ChatRemoteSession | null = null;
		if (need && need.toLowerCase() !== "any") {
			const target = await this.computerFor(ws, parent, me.id, need, agent.name);
			computer = target.name;
			const version = this.deps.links.version(target.id);
			if (version && compareVersions(version, REMOTE_SESSION_RUNNER_VERSION) >= 0) {
				// A live session on that computer (plan 20): the agent itself works there, in a folder of its own.
				const words = need.toLowerCase();
				remote = { runnerId: target.id, runnerName: target.name, agent: agent.name, cardMessageId: null, folder: null, ...(/\bgpu\b/.test(words) ? { gpu: true } : {}), ...(/\b(kvm|android)\b/.test(words) ? { kvm: true } : {}) };
				text = `${request.task}\n\nThis task needs ${need}, so you work on ${computer}: your working directory there is a folder of this session's own (\`sessions/<session>\`), with each of the project's repositories in it as a git repository of its own, starting from the project's current state (your changes are its diff). Build and run commands there directly. The folder stays after you finish, for review; nothing you change reaches the project by itself, so say in your reply what you changed and where.`;
			} else {
				// An older runner: the agent stays here and runs commands there.
				await this.deps.db.update(container).set({ remoteRunnerId: target.id }).where(eq(container.id, parent.containerId!));
				text = `${request.task}\n\nThis task needs ${need}. Run its builds and commands on ${computer} with \`yard remote run "<command>"\` (this project's remote computer is now ${computer}; \`yard remote status\` follows a run). What a run writes comes back under \`.yard/remote/<run>/\`; commit what belongs in the repository from here.`;
			}
		}
		const title = `${agent.name}: ${request.task.split("\n")[0]!}`.slice(0, 120);
		const made = await this.startChild(ws, parent, me, { choice: { agentId: agent.id }, text, title, key: request.key, remote, ask: remote ? { agentId: agent.id, model: agent.model ?? null, task: request.task } : undefined });
		if ("existing" in made) return made;
		const permission = made.remoteSession?.permission?.state === "waiting" ? ("waiting" as const) : undefined;
		console.log(JSON.stringify({ tag: "agent_called", parent: parent.id, child: made.id, agent: agent.id, computer, session: !!remote, ...(permission ? { permission } : {}) }));
		return { ...(await this.report(made)), agent: agent.name, computer, existing: false, ...(permission ? { permission } : {}) };
	}

	/** `yard agent list`: the workspace's agents that are on, as the lead reads them. */
	async list(ws: WorkspaceRow) {
		const all = (await this.deps.crew.agents(ws.id)).filter((a) => a.enabled);
		return { agents: all.map((a) => ({ name: a.name, cli: a.provider, model: a.model, lead: a.lead, tags: a.tags, firstFor: a.firstFor, computer: a.computer, spec: a.instructions })) };
	}

	/**
	 * A computer for `need` (a computer's name, or words its platform and spec must hold: `windows`, `gpu`) that the
	 * workspace allows and is online, made the project's remote computer. None: 409 `no_computer`.
	 */
	private async computerFor(ws: WorkspaceRow, parent: ChatRow, userId: string, need: string, agentName: string): Promise<{ id: string; name: string }> {
		const { remoteRuns } = this.deps;
		if (!parent.containerId) throw new RequestError(409, "no_project", `${agentName} works on another computer, which needs a project: start one for this work, or call it with --computer any.`);
		const words = need.toLowerCase().replace(/^os:\s*/, "").split(/[\s,]+/).filter(Boolean);
		const fits = (r: { name: string; platform: string; spec: string }) => agentSlug(r.name) === agentSlug(need) || words.every((w) => `${r.platform} ${r.spec}`.toLowerCase().includes(w));
		const runners = (await remoteRuns.eligibleRunners(ws, null, userId, parent.containerId)).filter(fits);
		const usable = runners.find((r) => r.online && !r.outdated && (r.state === "confirmed" || r.state === "reported"));
		if (!usable) {
			const offline = runners.filter((r) => !r.online).map((r) => r.name);
			const notAllowed = runners.filter((r) => r.online && r.state === "not-allowed").map((r) => r.name);
			const why = offline.length ? `${offline.join(", ")} ${offline.length === 1 ? "fits but is" : "fit but are"} offline` : notAllowed.length ? `${notAllowed.join(", ")} ${notAllowed.length === 1 ? "fits but is" : "fit but are"} not allowed in this workspace` : "no computer of the organization fits";
			throw new RequestError(409, "no_computer", `${agentName} needs ${need}, and ${why}. Ask the person: wait for it (call again once it is online), or have it done elsewhere (--computer any).`);
		}
		return { id: usable.id, name: usable.name };
	}

	/** A child chat of `parent` that is sent `text` with `choice`; or the one a retry with the same key already made. */
	private async startChild(ws: WorkspaceRow, parent: ChatRow, me: UserRow, input: { choice: { ruleId?: string; agentId?: string }; text: string; title: string; key?: string; remote?: ChatRemoteSession | null; ask?: { agentId: string; model: string | null; task: string } }): Promise<ChatRow | (ChildReport & { existing: true })> {
		const { db, chats, agents } = this.deps;
		if ((await this.depthOf(parent)) + 1 > ws.delegateMaxDepth) throw new RequestError(409, "delegate_depth", `This workspace lets work be handed on ${ws.delegateMaxDepth} level${ws.delegateMaxDepth === 1 ? "" : "s"} deep: do this yourself.`);
		if ((await this.workingChildren(parent)) >= ws.delegateMaxChildren) throw new RequestError(429, "delegate_limit", `This workspace runs at most ${ws.delegateMaxChildren} children at once: wait for one (yard crew status), or do this yourself.`);
		await this.refuseRunaway(parent, ws);
		const { choice, text, title } = input;
		// Told now, rather than as a child that fails a moment later.
		await agents.resolve(me.id, choice, { workspaceId: ws.id, containerId: parent.containerId });
		const request = { key: input.key };
		const [made] = await db
			.insert(chat)
			.values({ workspaceId: ws.id, containerId: parent.containerId, userId: me.id, parentChatId: parent.id, kind: "child", requestKey: request.key ?? null, sourceSeq: parent.nextSeq - 1, blockTitle: title, remoteSession: input.remote ?? null })
			.onConflictDoNothing()
			.returning();
		if (!made) {
			const [raced] = await db.select().from(chat).where(and(eq(chat.parentChatId, parent.id), eq(chat.requestKey, request.key ?? "")));
			if (raced) return { ...(await this.report(raced)), existing: true };
			throw new RequestError(409, "chat_not_made", "The child could not be made. Try again.");
		}
		chats.announce(made);
		const remote = input.remote;
		if (remote) {
			// Its card first, so the session's first events have somewhere to go.
			const card = newCard({ chatId: made.id, title, agent: remote.agent, computer: remote.runnerName });
			const posted = await chats.post(parent, { role: "system", text: `${remote.agent} works on ${remote.runnerName}: ${title}`, meta: { childChat: { chatId: made.id, title }, remoteSession: card } });
			made.remoteSession = { ...remote, cardMessageId: posted.id };
			// The computer's owner is asked first, as for a remote run: nothing goes there until they allow it.
			let asked: Awaited<ReturnType<AppDeps["remoteRuns"]["askSession"]>>;
			try {
				const [ctr] = await db.select().from(container).where(eq(container.id, parent.containerId!));
				if (!ctr || !input.ask) throw new RequestError(409, "no_project", "A session on another computer needs a project.");
				asked = await this.deps.remoteRuns.askSession(ws, ctr, { runner: { id: remote.runnerId, name: remote.runnerName }, chatId: made.id, agentId: input.ask.agentId, agent: remote.agent, model: input.ask.model, task: input.ask.task, message: text }, { userId: me.id });
			} catch (err) {
				const why = err instanceof Error ? err.message : String(err);
				made.remoteSession = { ...made.remoteSession, permission: { runId: "", state: "refused", why } };
				await db.update(chat).set({ remoteSession: made.remoteSession, closedAt: new Date() }).where(eq(chat.id, made.id));
				await this.setSessionCard(parent, posted.id, { state: "failed", summary: why.slice(0, 400) });
				throw err;
			}
			made.remoteSession = { ...made.remoteSession, permission: { runId: asked.runId, state: asked.state === "standing" ? "allowed" : "waiting" }, packed: asked.packed, timeoutMinutes: asked.timeoutMinutes };
			await db.update(chat).set({ remoteSession: made.remoteSession }).where(eq(chat.id, made.id));
			if (asked.state === "waiting") {
				await this.setSessionCard(parent, posted.id, { text: `Waiting for permission on ${remote.runnerName}: its owner answers the prompt (it expires in ${REMOTE_APPROVAL_MINUTES} minutes).` });
				return made;
			}
		}
		await chats.send(made, me, { text, ...choice, fromChat: await this.leadOf(parent) }, "chat");
		if (!remote) await chats.post(parent, { role: "system", text: `Started a child: ${title}`, meta: { childChat: { chatId: made.id, title } } });
		return made;
	}

	/**
	 * The computer's owner answered a live session's permission prompt, or nobody did in time (`RemoteRuns.settleSession`).
	 * Allowed: the task the prompt showed is sent to the child, as it would have been at once. Refused: the child is
	 * closed unstarted, its card says why, and its parent is told as when a child ends.
	 */
	async sessionAnswered(chatId: string, runId: string, outcome: "allowed" | "refused", why: string | null): Promise<void> {
		const { db, chats } = this.deps;
		const child = await chats.byId(chatId);
		const remote = child?.remoteSession;
		if (!child || !remote || remote.permission?.runId !== runId || remote.permission.state !== "waiting") return;
		const next: ChatRemoteSession = { ...remote, permission: { runId, state: outcome, ...(why ? { why } : {}) } };
		await db.update(chat).set({ remoteSession: next, ...(outcome === "refused" ? { closedAt: new Date() } : {}) }).where(eq(chat.id, chatId));
		const parent = child.parentChatId ? await chats.byId(child.parentChatId) : null;
		const [run] = await db.select({ command: remoteRun.command, startedBy: remoteRun.startedBy, approval: remoteRun.approval }).from(remoteRun).where(eq(remoteRun.id, runId));
		const [person] = run?.startedBy ? await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, run.startedBy)) : [];
		console.log(JSON.stringify({ tag: "remote_session_answered", chatId, runId, outcome }));
		if (outcome === "allowed" && run && person && parent) {
			const agentId = run.approval?.preview.session?.agentId;
			if (remote.cardMessageId) await this.setSessionCard(parent, remote.cardMessageId, { text: "" });
			await chats.send({ ...child, remoteSession: next }, person, { text: run.command, ...(agentId ? { agentId } : {}), fromChat: await this.leadOf(parent) }, "chat");
			return;
		}
		if (!parent) return;
		const reason = why ?? "It was not allowed.";
		if (remote.cardMessageId) await this.setSessionCard(parent, remote.cardMessageId, { state: "stopped", summary: `Not started: ${reason}`.slice(0, 400) });
		if (parent.closedAt || !person || this.delivered.delete(child.id)) return;
		const item = await chats.send(parent, person, { text: `Your child “${child.blockTitle ?? child.id}” (${child.id}) was not started on ${remote.runnerName}: ${reason} Nothing was sent there.`, fromChat: await chats.describe(child) }, "chat");
		if (chats.isRunning(parent.id)) await chats.steer(parent, item.id, person.id, true).catch(() => {});
	}

	/** Rewrites a live session's card in its parent (`RemoteSessionCards` does while it runs). */
	private async setSessionCard(parent: ChatRow, messageId: string, patch: Partial<Pick<RemoteSessionCard, "state" | "text" | "summary">>): Promise<void> {
		const [message] = await this.deps.db.select().from(chatMessage).where(eq(chatMessage.id, messageId));
		const card = message?.meta.remoteSession;
		if (!message || !card) return;
		await this.deps.chats.update(parent, messageId, { text: message.text, meta: { ...message.meta, remoteSession: { ...card, ...patch, updatedAt: new Date().toISOString() } } });
	}

	/**
	 * Children wake their parent, and a woken parent can start more: since a person last wrote, a chat starts at most as
	 * many as one exchange's worth of turns, each with its children. This runs on a person's subscription.
	 */
	private async refuseRunaway(parent: ChatRow, ws: WorkspaceRow): Promise<void> {
		const { db } = this.deps;
		const [person] = await db.select({ at: chatMessage.createdAt }).from(chatMessage).where(and(eq(chatMessage.chatId, parent.id), eq(chatMessage.role, "user"), isNull(chatMessage.fromAgentId), sql`${chatMessage.meta}->'fromChat' IS NULL`)).orderBy(desc(chatMessage.seq)).limit(1);
		const [{ started } = { started: 0 }] = await db
			.select({ started: sql<number>`count(*)::int` })
			.from(chat)
			.where(and(eq(chat.parentChatId, parent.id), eq(chat.kind, "child"), person ? sql`${chat.createdAt} > ${person.at.toISOString()}` : undefined));
		const allowed = ws.delegateMaxChildren * Math.max(1, ws.agentTurnLimit);
		if (started >= allowed) throw new RequestError(429, "delegate_limit", `This chat has started ${started} children since a person last wrote in it. Ask them before starting more.`);
	}

	/** What a child has come to. */
	async report(row: ChatRow): Promise<ChildReport> {
		const { db, chats } = this.deps;
		const [last] = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		const working = await chats.working(row);
		const fresh = (await chats.byId(row.id)) ?? row;
		const questions = last?.meta?.questions ?? [];
		const waiting = fresh.remoteSession?.permission?.state === "waiting";
		const refused = fresh.remoteSession?.permission?.state === "refused" ? fresh.remoteSession.permission.why : undefined;
		if (waiting || (refused && !last)) return { child: row.id, title: row.blockTitle ?? "Child", state: waiting ? "running" : "stopped", questions: [], reply: waiting ? `Waiting for permission on ${fresh.remoteSession!.runnerName}: its owner answers the prompt.` : `Not started: ${refused}` };
		const state: ChildReport["state"] = working && !fresh.closedAt ? "running" : fresh.status === "awaiting_input" || questions.length ? "awaiting_input" : last?.meta?.cancelled || (!last && fresh.closedAt) ? "stopped" : last?.meta?.error ? "failed" : "done";
		return { child: row.id, title: row.blockTitle ?? "Child", state, questions, reply: last?.text ? last.text.slice(0, REPORT_CHARS) : null };
	}

	/** `yard crew status`. `waiting`: a `--wait` asks, and what it reads it reports itself. */
	async status(ref: string, kind: "turn" | "terminal", request: { child?: string; waiting?: boolean }) {
		const parent = await this.turnChat(ref, kind);
		const children = (await this.deps.chats.childrenOf(parent.id)).filter((c) => c.kind === "child" && (!request.child || c.id === request.child));
		if (request.child && !children.length) throw new RequestError(404, "child_not_found", `${request.child} is not a child of this chat (yard crew status lists them).`);
		const reports = await Promise.all(children.map((c) => this.report(c)));
		if (request.waiting) {
			for (const r of reports) {
				this.waiters.set(r.child, Date.now());
				if (r.state !== "running") this.delivered.add(r.child);
			}
		}
		return { children: reports };
	}

	/** `yard crew cancel`: stops a child of this chat. */
	async cancel(ref: string, kind: "turn" | "terminal", childId: string) {
		const parent = await this.turnChat(ref, kind);
		const child = await this.deps.chats.byId(childId);
		if (!child || child.parentChatId !== parent.id || child.kind !== "child") throw new RequestError(404, "child_not_found", `${childId} is not a child of this chat (yard crew status lists them).`);
		this.delivered.add(child.id);
		await this.deps.chats.halt(child);
		return { child: child.id, cancelled: true };
	}

	// ---- the end of a child's turn -----------------------------------------------------

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		const row = end.chat;
		if (!row.parentChatId || row.kind === "main" || end.continues || end.held) return;
		const parent = await this.deps.chats.byId(row.parentChatId);
		if (!parent) return;
		if (row.kind === "second_opinion") return this.setCard(parent, row.id, "answered");
		if (row.stepId) return this.stepEnded(parent, row, end);
		await this.tellParent(parent, row, end);
	}

	/**
	 * A child ended: its parent hears of it without its turn ending. A running turn takes it as a steer when its CLI reads
	 * one; otherwise it waits in the queue, and starts a turn when the parent has ended.
	 */
	private async tellParent(parent: ChatRow, child: ChatRow, end: TurnEnd): Promise<void> {
		if (parent.closedAt || this.delivered.delete(child.id)) return;
		if (end.cancelled) return void (await this.deps.chats.post(parent, { role: "system", text: `The child “${child.blockTitle ?? child.id}” was stopped.` }));
		// A `--wait` is reading it: only if that wait goes away first does the parent get it another way.
		const asked = this.waiters.get(child.id);
		if (asked && Date.now() - asked < WAITER_FRESH_MS) {
			const later = setTimeout(() => {
				if (!this.delivered.delete(child.id)) void this.wake(parent, child, end).catch((err) => console.error(JSON.stringify({ tag: "crew_wake_failed", child: child.id, error: String(err) })));
				this.waiters.delete(child.id);
			}, WAITER_GRACE_MS);
			later.unref?.();
			return;
		}
		await this.wake(parent, child, end);
	}

	private async wake(parent: ChatRow, child: ChatRow, end: TurnEnd): Promise<void> {
		const { chats, db } = this.deps;
		const [person] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, end.userId));
		const report = await this.report(child);
		if (!person) return;
		const how = report.state === "failed" ? `failed: ${end.error?.message ?? "see its chat"}` : report.state === "awaiting_input" ? "has a question a person answers in its chat" : "finished";
		const questions = report.questions.length ? `\n\nIt asks:\n${report.questions.map((q) => `- ${q.question}`).join("\n")}` : "";
		const text = `Your child “${report.title}” (${child.id}) ${how}.${report.reply ? `\n\nIts last reply:\n\n${report.reply}` : ""}${questions}`;
		const item = await chats.send(parent, person, { text, fromChat: await chats.describe(child) }, "chat");
		if (chats.isRunning(parent.id)) await chats.steer(parent, item.id, person.id, true).catch(() => {});
	}

	// ---- second opinions ---------------------------------------------------------------

	private async setCard(parent: ChatRow, childId: string, state: "asked" | "answered" | "sent" | "dismissed"): Promise<void> {
		const { db, chats } = this.deps;
		const [card] = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, parent.id), sql`${chatMessage.meta}->'secondOpinion'->>'chatId' = ${childId}`)).limit(1);
		if (card) await chats.update(parent, card.id, { text: card.text, meta: { ...card.meta, secondOpinion: { chatId: childId, state } } });
	}

	/**
	 * Ask another agent: answered in a child chat that quotes the parent's messages so far (`forkedFromId`). The first
	 * agent is told nothing: the card in its chat is a system line, which no turn's prompt carries, until `sendSecondOpinion`.
	 */
	async askSecondOpinion(parent: ChatRow, me: UserRow, input: z.infer<typeof AskSecondOpinionBody>): Promise<ChatRow> {
		const { db, chats, crew, agents } = this.deps;
		if (parent.kind !== "main") throw new RequestError(409, "not_a_main_chat", "Ask from the chat itself.");
		const { sourceSeq: wanted, text, ...choice } = input;
		await agents.resolve(me.id, choice, { workspaceId: parent.workspaceId, containerId: parent.containerId });
		const last = parent.nextSeq - 1;
		const sourceSeq = wanted && wanted <= last ? wanted : last;
		const names = await crew.agents(parent.workspaceId);
		const who = names.find((a) => a.id === input.agentId)?.name ?? "another agent";
		const title = `Second opinion: ${text.split("\n")[0]!.slice(0, 100)}`;
		const [made] = await db.insert(chat).values({ workspaceId: parent.workspaceId, containerId: parent.containerId, userId: me.id, parentChatId: parent.id, kind: "second_opinion", sourceSeq, forkedFromId: parent.id, forkedSeq: sourceSeq, blockTitle: title }).returning();
		chats.announce(made!);
		await chats.post(parent, { role: "system", userId: me.id, text: `Asked ${who} for a second opinion.`, meta: { secondOpinion: { chatId: made!.id, state: "asked" } } });
		await chats.send(made!, me, { text, ...choice, fromChat: await chats.describe(parent) }, "chat");
		return made!;
	}

	private async opinionOf(parent: ChatRow, childId: string): Promise<ChatRow> {
		const child = await this.deps.chats.byId(childId);
		if (!child || child.parentChatId !== parent.id || child.kind !== "second_opinion") throw new RequestError(404, "second_opinion_not_found");
		return child;
	}

	/** Send to it: the answer goes to the first agent as a message, and only now can its prompt carry it. */
	async sendSecondOpinion(parent: ChatRow, me: UserRow, childId: string, note?: string): Promise<void> {
		const { db, chats } = this.deps;
		const child = await this.opinionOf(parent, childId);
		const [answer] = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, child.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		if (!answer?.text.trim() || (await chats.working(child))) throw new RequestError(409, "no_answer_yet", "It has not answered yet.");
		const [card] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, parent.id), sql`${chatMessage.meta}->'secondOpinion'->>'chatId' = ${child.id}`)).limit(1);
		if (card?.meta?.secondOpinion?.state === "sent") throw new RequestError(409, "already_sent", "This second opinion was sent already.");
		const agents = await this.deps.crew.agents(parent.workspaceId);
		const who = agents.find((a) => a.id === answer.workspaceAgentId)?.name ?? answer.meta?.agent?.provider ?? "Another agent";
		const text = `${who} gave a second opinion on this chat:\n\n${answer.text}${note?.trim() ? `\n\n${me.name} adds: ${note.trim()}` : ""}`;
		await chats.send(parent, me, { text, fromChat: { ...(await chats.describe(child)), reply: true } }, "chat");
		await this.setCard(parent, child.id, "sent");
	}

	async followUpSecondOpinion(parent: ChatRow, me: UserRow, childId: string, text: string): Promise<void> {
		const child = await this.opinionOf(parent, childId);
		if (child.closedAt) throw new RequestError(409, "chat_closed", "This second opinion was dismissed.");
		await this.setCard(parent, child.id, "asked");
		await this.deps.chats.send(child, me, { text, fromChat: await this.deps.chats.describe(parent) }, "chat");
	}

	async dismissSecondOpinion(parent: ChatRow, childId: string): Promise<void> {
		const { chats, db } = this.deps;
		const child = await this.opinionOf(parent, childId);
		await chats.halt(child);
		await db.update(chat).set({ closedAt: new Date() }).where(and(eq(chat.id, child.id), isNull(chat.closedAt)));
		await this.setCard(parent, child.id, "dismissed");
	}

	// ---- proposed steps ----------------------------------------------------------------

	private serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
		const next = (this.stepWrites.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
		this.stepWrites.set(key, next);
		void next.finally(() => {
			if (this.stepWrites.get(key) === next) this.stepWrites.delete(key);
		}).catch(() => {});
		return next;
	}

	/**
	 * Start N steps: a child per step under the parent, each run through the resolver as soon as what it waits for is
	 * done, up to the workspace's children at once. Pressing it again starts nothing twice.
	 */
	async startSteps(parent: ChatRow, me: UserRow, ws: WorkspaceRow, messageId: string, edited?: Omit<ChatStepRun, "state" | "chatId" | "error">[]): Promise<ChatStepRun[]> {
		const { db, chats } = this.deps;
		if (parent.kind !== "main") throw new RequestError(409, "not_a_main_chat", "Start the steps from the chat itself.");
		const [message] = await db.select().from(chatMessage).where(and(eq(chatMessage.id, messageId), eq(chatMessage.chatId, parent.id)));
		if (!message?.meta?.steps?.length) throw new RequestError(404, "steps_not_found", "That message proposes no steps.");
		return this.serial(message.id, async () => {
			const [fresh] = await db.select().from(chatMessage).where(eq(chatMessage.id, message.id));
			const had = fresh!.meta.steps ?? [];
			const running = had.filter((s) => s.state !== "proposed");
			const wanted = edited ?? had;
			const ids = new Set(wanted.map((s) => s.id));
			const steps: ChatStepRun[] = wanted.map((s) => running.find((r) => r.id === s.id) ?? { id: s.id, title: s.title, task: s.task, ...(s.rule ? { rule: s.rule } : {}), ...(s.agent ? { agent: s.agent } : {}), ...(s.after?.length ? { after: s.after.filter((a) => ids.has(a)) } : {}), state: "waiting", chatId: null });
			for (const step of steps) {
				if (step.chatId) continue;
				const key = `step:${message.seq}:${step.id}`;
				const [made] = await db.insert(chat).values({ workspaceId: parent.workspaceId, containerId: parent.containerId, userId: me.id, parentChatId: parent.id, kind: "child", stepId: step.id, sourceSeq: message.seq, requestKey: key, blockTitle: step.title.slice(0, 120) }).onConflictDoNothing().returning();
				const row = made ?? (await db.select().from(chat).where(and(eq(chat.parentChatId, parent.id), eq(chat.requestKey, key))))[0];
				if (made) chats.announce(made);
				step.chatId = row?.id ?? null;
			}
			return this.advance(parent, me, ws, message.id, steps);
		});
	}

	/** Starts what can start now, and stores the steps. */
	private async advance(parent: ChatRow, me: UserRow, ws: WorkspaceRow, messageId: string, steps: ChatStepRun[]): Promise<ChatStepRun[]> {
		const { chats, crew, agents, db } = this.deps;
		const rules = await crew.rules(ws.id, parent.containerId);
		const crewAgents = await crew.agents(ws.id);
		const stateOf = (id: string) => steps.find((s) => s.id === id)?.state;
		for (const step of steps) if (step.state === "waiting" && step.after?.some((a) => ["failed", "stopped", "skipped"].includes(stateOf(a) ?? ""))) step.state = "skipped";
		let running = steps.filter((s) => s.state === "running").length;
		for (const step of steps) {
			if (step.state !== "waiting" || !step.chatId || running >= ws.delegateMaxChildren) continue;
			if (step.after?.some((a) => stateOf(a) !== "done")) continue;
			const child = await chats.byId(step.chatId);
			if (!child) continue;
			const rule = step.rule ? rules.find((r) => r.name === step.rule || agentSlug(r.name) === agentSlug(step.rule!)) : undefined;
			const agent = step.agent ? crewAgents.find((a) => a.name === step.agent || agentSlug(a.name) === agentSlug(step.agent!)) : undefined;
			const choice = { ...(rule ? { ruleId: rule.id } : {}), ...(agent ? { agentId: agent.id } : {}) };
			try {
				await agents.resolve(me.id, choice, { workspaceId: ws.id, containerId: parent.containerId });
				await chats.send(child, me, { text: step.task, ...choice, fromChat: await this.leadOf(parent) }, "chat");
				step.state = "running";
				running++;
			} catch (err) {
				step.state = "failed";
				step.error = err instanceof Error ? err.message : "It could not start.";
			}
		}
		const [message] = await db.select().from(chatMessage).where(eq(chatMessage.id, messageId));
		if (message) await chats.update(parent, message.id, { text: message.text, meta: { ...message.meta, steps } });
		return steps;
	}

	private async stepEnded(parent: ChatRow, child: ChatRow, end: TurnEnd): Promise<void> {
		const { db } = this.deps;
		const [message] = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, parent.id), eq(chatMessage.seq, child.sourceSeq ?? -1)));
		if (!message) return;
		await this.serial(message.id, async () => {
			const [fresh] = await db.select().from(chatMessage).where(eq(chatMessage.id, message.id));
			const steps = (fresh?.meta.steps ?? []).map((s) => (s.chatId === child.id ? { ...s, state: end.cancelled ? ("stopped" as const) : end.error ? ("failed" as const) : ("done" as const), ...(end.error ? { error: end.error.message } : {}) } : s));
			const [ws] = await db.select().from(workspace).where(eq(workspace.id, parent.workspaceId));
			const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, end.userId));
			if (ws && me) await this.advance(parent, me, ws, message.id, steps);
		});
	}
}

