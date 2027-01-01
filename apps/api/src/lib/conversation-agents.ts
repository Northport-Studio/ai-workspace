/**
 * Agents in conversations (spec, Phase 5 items 15–21). A person writes `@claude` in a direct message, a channel, a
 * thread or a project's conversation: their own agent answers, on their own account, in their own chat session (the
 * person's chat of the project for a project's conversation; their chat of that conversation otherwise). The turn is
 * given the message, the last 8 messages before it (or the whole thread) and what those reference; older ones only
 * through `yard conversation read`, which the answer then names in its "Read:" line. It never reads a conversation the
 * asker is not in.
 *
 * An agent never makes or changes anything from a conversation directly: it posts a proposal card (`agent_proposal`)
 * that the asker confirms, or, for someone else's project, a suggested change that only the owner approves (with
 * standing rules, `approval_rule`). Approving sends the change to the owner's agent, in the owner's project chat.
 */
import { AGENT_READ_DEFAULT, AGENT_READ_MAX, agentHandlesIn, type AgentRead, readLines, RequestError, ruleAllows } from "@yard/shared";
import { ChangeProposal, ProjectProposal, type ApproveChoice } from "@yard/shared/contract";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { agentAccount, agentProposal, approvalRule, chatMessage, chatSummary, container, conversation, conversationAgentMember, conversationMessage, repo, user, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { ChatRow, TurnEnd } from "./chat/engine.ts";
import { conversationDtos, insertMessage, readableConversation, type ConversationRow, type MessageRow } from "./conversations.ts";
import { makesTask, messageToTask } from "./conversations/agent-task.ts";
import { describedItems } from "./items/description.ts";
import type { ProposalRow } from "./proposals.ts";

type UserRow = { id: string; name: string; email: string };
/** Who asks from a box: the person, and the turn (or terminal) that asks. */
type Caller = { workspaceId: string; userId: string; kind: "turn" | "terminal"; ref: string };

/** One `@agent` asked in a conversation, while its turn runs. */
interface Ask {
	itemId: string;
	chatId: string;
	conversationId: string;
	workspaceId: string;
	askedMessageId: string;
	/** Where the answer goes: the thread asked in, or the conversation itself. */
	threadRootId: string | null;
	askerId: string;
	provider: string;
	recent: number;
	thread: boolean;
	refs: string[];
	reads: AgentRead[];
	/** The proposal this thread is about, when asked in a proposal card's thread. */
	proposalId: string | null;
	/** The turn's id, once its box asked for something (`yard conversation read`, `yard proposal …`). */
	turnId: string | null;
}

const NO_ANSWER = "The agent finished without an answer.";

/** A message as the agent reads it: who, when, what (thread replies under their root). */
export function transcriptLine(row: Pick<MessageRow, "seq" | "body" | "deletedAt" | "createdAt" | "threadRootId" | "agentMeta">, who: string): string {
	const when = row.createdAt.toISOString().slice(0, 16).replace("T", " ");
	const text = row.deletedAt ? "(deleted)" : row.body.trim();
	return `${row.threadRootId ? "  ↳ " : ""}#${row.seq} ${who}${row.agentMeta ? " (agent)" : ""}, ${when}: ${text.replace(/\n/g, "\n    ")}`;
}

/** The text the asker's agent is sent for one `@agent` in a conversation. */
export function askText(input: { asker: string; where: string; conversationId: string; message: string; transcript: string[]; thread: boolean; proposal: { id: string; kind: string; payload: unknown } | null; summaries: { who: string; summary: string }[]; owner: string | null; ownsProject: boolean | null; items?: { key: string; title: string; description: string | null }[] }): string {
	const parts = [
		`${input.asker} asked you (@-mentioned you) in ${input.where} (conversation \`${input.conversationId}\`):`,
		"",
		"<message>",
		input.message.trim(),
		"</message>",
		"",
		input.thread ? "The thread it was asked in:" : `The messages before it here (the last ${AGENT_READ_DEFAULT} at most):`,
		"",
		"<conversation>",
		...(input.transcript.length ? input.transcript : ["(none)"]),
		"</conversation>",
	];
	if (input.items?.length)
		parts.push(
			"",
			`The items ${input.asker} is looking at, with their descriptions (\`yard item show <KEY>\` reads one again, \`yard item describe <KEY>\` changes it when asked to):`,
			"",
			...input.items.flatMap((i) => [`<item key="${i.key}" title="${i.title.replace(/"/g, "'")}">`, i.description ?? "(no description yet)", "</item>"]),
		);
	if (input.summaries.length) parts.push("", "Summaries other people shared of their own agent sessions on this project (their raw sessions are private):", "", ...input.summaries.flatMap((s) => [`<summary by="${s.who}">`, s.summary.trim(), "</summary>"]));
	if (input.proposal) parts.push("", `This thread is about your proposal \`${input.proposal.id}\` (${input.proposal.kind}). Its fields now:`, "", "```json", JSON.stringify(input.proposal.payload, null, 2), "```", "", `Changes asked here ("call the branch history-page, add Mia") go into it: \`yard proposal update ${input.proposal.id} --file <json>\` with all its fields. The card shows what changed.`);
	parts.push(
		"",
		"# How to answer",
		"",
		`Your answer is posted in the conversation as ${input.asker}'s agent, for everyone there to read: keep it short, and write it for them. Yard adds a line saying what you read.`,
		`- Older messages: \`yard conversation read ${input.conversationId} --before <seq> --limit 50\` (or \`--thread <message id>\`). Only conversations ${input.asker} is in can be read. Say in your answer that you read more.`,
		"- Never create or change anything from a conversation directly. Post a proposal and the person confirms it:",
		`  - a project: \`yard proposal project --file <json>\` with {"title", "description", "repos": [{"repo": "<slug>", "checkout": "worktree"|"direct", "branch"}], "context": ["<doc:…|task:…|file:…>", "recent messages"], "cycle", "task", "reviewers": ["<name>"], "agent": "<agent and account>"}. Nothing is made until ${input.asker} presses Start project.`,
		...(input.owner && input.ownsProject === false
			? [`  - this project is ${input.owner}'s, not ${input.asker}'s: you never change it. Suggest a change instead: \`yard proposal change --file <json>\` with {"title", "what": "spec"|"tasks"|"settings", "summary", "diff": "<unified diff>"}. Only ${input.owner} approves it.`]
			: []),
	);
	return parts.join("\n");
}

export class ConversationAgents {
	private readonly asks = new Map<string, Ask>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.chats.turnEnded.push((end) => this.onTurnEnd(end));
	}

	/**
	 * A message was posted: each agent it `@`s (the writer's own, signed in) is asked, and in a direct message every
	 * agent of the writer's that is in it answers, `@`ed or not (an agent DM is a conversation with it). Never throws: a
	 * failed ask is posted.
	 */
	async onMessage(conv: ConversationRow, row: MessageRow, writer: UserRow, chosenAccountId?: string): Promise<void> {
		// The composer's model picker: an `@agent` of that account's provider goes to that account (the writer's own only).
		const [chosen] = chosenAccountId
			? await this.deps.db
					.select({ id: agentAccount.id, provider: agentAccount.provider })
					.from(agentAccount)
					.where(and(eq(agentAccount.id, chosenAccountId), eq(agentAccount.userId, writer.id)))
					.catch(() => [])
			: [];
		const asks: { provider: string; accountId?: string }[] = agentHandlesIn(row.body).map((provider) => ({ provider, accountId: chosen?.provider === provider ? chosen.id : undefined }));
		for (const member of await this.dmAgentsOf(conv, writer.id).catch(() => [])) if (!asks.some((a) => a.provider === member.provider)) asks.push(member);
		for (const { provider, accountId } of asks) {
			await this.ask(conv, row, writer, provider, accountId).catch(async (err) => {
				const reason = err instanceof RequestError ? err.message : "Something went wrong.";
				if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "conversation_agent_failed", conversationId: conv.id, provider, error: String(err) }));
				await this.answer(conv, { threadRootId: row.threadRootId, askerId: writer.id, provider, read: [] }, `Could not ask your agent: ${reason}`, null);
			});
		}
	}

	/** The writer's own agents that are members of a direct message (none elsewhere): they answer every message there. */
	private async dmAgentsOf(conv: ConversationRow, writerId: string): Promise<{ provider: string; accountId: string }[]> {
		if (conv.kind !== "dm") return [];
		return this.deps.db
			.select({ provider: agentAccount.provider, accountId: agentAccount.id })
			.from(conversationAgentMember)
			.innerJoin(agentAccount, eq(agentAccount.id, conversationAgentMember.agentAccountId))
			.where(and(eq(conversationAgentMember.conversationId, conv.id), eq(agentAccount.userId, writerId)))
			.orderBy(asc(conversationAgentMember.createdAt));
	}

	private async ask(conv: ConversationRow, row: MessageRow, writer: UserRow, provider: string, accountId?: string): Promise<void> {
		const { db, chats } = this.deps;
		// Only the writer's own agent, signed in: `@claude` never reaches someone else's. A DM's member agent is that account.
		const [account] = await db
			.select({ id: agentAccount.id })
			.from(agentAccount)
			.where(and(eq(agentAccount.userId, writer.id), eq(agentAccount.provider, provider as typeof agentAccount.$inferSelect.provider), eq(agentAccount.status, "active"), accountId ? eq(agentAccount.id, accountId) : undefined))
			.orderBy(desc(agentAccount.isActive))
			.limit(1);
		if (!account) throw new RequestError(409, "agent_required", `You have no ${provider} account signed in. Add one in Settings → Agents.`);
		// It reads only what the asker may read (criterion 47).
		await readableConversation(db, writer.id, conv.id);
		// A channel message (not a thread reply) becomes a task the agent works on (W35).
		if (makesTask(conv, row)) {
			await messageToTask(this.deps, conv, row, writer, { provider, accountId: account.id });
			return;
		}
		const window = await this.windowOf(conv, row);
		const names = await this.namesOf(window.map((m) => m.userId));
		const refs = [...new Set([row, ...window].flatMap((m) => referencesOfMarkdown(m.body).map((ref) => ref.label ?? entityKey(ref))))].slice(0, 20);
		const proposal = row.threadRootId ? ((await db.select().from(agentProposal).where(eq(agentProposal.messageId, row.threadRootId)))[0] ?? null) : null;
		const ctr = conv.kind === "project" && conv.containerId ? ((await db.select().from(container).where(eq(container.id, conv.containerId)))[0] ?? null) : null;
		const ownerName = ctr?.createdBy ? ((await this.namesOf([ctr.createdBy])).get(ctr.createdBy) ?? null) : null;
		const summaries = ctr ? await this.summariesFor(ctr.id, writer.id) : [];
		const where = await this.whereOf(conv, writer.id);
		const chat: ChatRow = ctr ? await chats.ensure(conv.workspaceId, ctr.id, writer.id) : await chats.ensureConversationChat(conv.workspaceId, conv.id, writer.id);
		const text = askText({
			asker: writer.name,
			where,
			conversationId: conv.id,
			message: row.body,
			transcript: window.map((m) => transcriptLine(m, names.get(m.userId) ?? "Someone")),
			thread: !!row.threadRootId,
			proposal: proposal ? { id: proposal.id, kind: proposal.kind, payload: proposal.payload } : null,
			summaries,
			owner: ownerName,
			ownsProject: ctr ? ctr.createdBy === writer.id : null,
			// What the Ask panel is looking at (its linked refs): an item comes with its description.
			items: await describedItems(db, conv.orgId, writer.id, conv.linkedRefs ?? []),
		});
		const item = await chats.send(chat, writer, { text, provider: provider as never, accountId: account.id }, "chat");
		this.asks.set(item.id, {
			itemId: item.id,
			chatId: chat.id,
			conversationId: conv.id,
			workspaceId: conv.workspaceId,
			askedMessageId: row.id,
			threadRootId: row.threadRootId,
			askerId: writer.id,
			provider,
			recent: row.threadRootId ? window.length : Math.min(window.length, AGENT_READ_DEFAULT),
			thread: !!row.threadRootId,
			refs,
			reads: [],
			proposalId: proposal?.id ?? null,
			turnId: null,
		});
	}

	/** The last 8 messages before `row` in the conversation, or its whole thread (root first). */
	private async windowOf(conv: ConversationRow, row: MessageRow): Promise<MessageRow[]> {
		const { db } = this.deps;
		if (row.threadRootId) {
			return db
				.select()
				.from(conversationMessage)
				.where(and(eq(conversationMessage.conversationId, conv.id), or(eq(conversationMessage.id, row.threadRootId), eq(conversationMessage.threadRootId, row.threadRootId)), lt(conversationMessage.seq, row.seq)))
				.orderBy(asc(conversationMessage.seq))
				.limit(AGENT_READ_MAX);
		}
		const rows = await db
			.select()
			.from(conversationMessage)
			.where(and(eq(conversationMessage.conversationId, conv.id), lt(conversationMessage.seq, row.seq), or(isNull(conversationMessage.threadRootId), eq(conversationMessage.alsoInChannel, true))))
			.orderBy(desc(conversationMessage.seq))
			.limit(AGENT_READ_DEFAULT);
		return rows.reverse();
	}

	private async namesOf(ids: string[]): Promise<Map<string, string>> {
		const unique = [...new Set(ids)];
		if (!unique.length) return new Map();
		return new Map((await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, unique))).map((u) => [u.id, u.name]));
	}

	private async whereOf(conv: ConversationRow, viewer: string): Promise<string> {
		const [dto] = await conversationDtos(this.deps.db, [conv], viewer);
		return conv.kind === "channel" ? `the channel #${dto?.name ?? "channel"}` : conv.kind === "dm" ? `a direct message with ${dto?.name ?? "someone"}` : `the conversation of the project ${dto?.name ?? ""}`.trim();
	}

	/** Other people's shared summaries of their sessions on a project. */
	async summariesFor(containerId: string, except: string | null): Promise<{ who: string; summary: string }[]> {
		const rows = await this.deps.db
			.select({ userId: chatSummary.userId, summary: chatSummary.summary, name: user.name })
			.from(chatSummary)
			.innerJoin(user, eq(user.id, chatSummary.userId))
			.where(and(eq(chatSummary.containerId, containerId), except ? ne(chatSummary.userId, except) : undefined))
			.orderBy(desc(chatSummary.sharedAt))
			.limit(10);
		return rows.map((r) => ({ who: r.name, summary: r.summary }));
	}

	/** Posts an agent's message into the conversation, signed as the asker's agent, with what it read. */
	private async answer(conv: ConversationRow, ask: { threadRootId: string | null; askerId: string; provider: string; read: string[] }, body: string, turnId: string | null): Promise<MessageRow> {
		const [dto] = await conversationDtos(this.deps.db, [conv], ask.askerId);
		return insertMessage(this.deps, conv, { userId: ask.askerId, body, threadRootId: ask.threadRootId, agentTurnId: turnId ?? `turn_${Date.now().toString(36)}`, agentMeta: { label: ask.provider, provider: ask.provider, read: ask.read } }, dto?.name ?? "Conversation");
	}

	private readOf(ask: Ask): string[] {
		return readLines({ recent: ask.recent, thread: ask.thread, refs: ask.refs, reads: ask.reads, here: ask.conversationId });
	}

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		const ask = end.itemId ? this.asks.get(end.itemId) : undefined;
		if (!ask || end.held || end.continues) return;
		this.asks.delete(ask.itemId);
		const { db } = this.deps;
		const [conv] = await db.select().from(conversation).where(eq(conversation.id, ask.conversationId));
		if (!conv) return;
		const [last] = await db.select({ text: chatMessage.text, role: chatMessage.role }).from(chatMessage).where(eq(chatMessage.chatId, ask.chatId)).orderBy(desc(chatMessage.seq)).limit(1);
		const text = last?.role === "agent" && last.text.trim() ? last.text.trim() : end.error ? `The agent stopped: ${end.error.message}` : end.cancelled ? "The agent was stopped." : NO_ANSWER;
		await this.answer(conv, { ...ask, read: this.readOf(ask) }, text, end.turnId);
	}

	/** The ask a box's turn answers (`claims.ref`), or a refusal. */
	private askOfTurn(turnId: string): Ask {
		const turn = this.deps.chats.turnOf(turnId);
		const ask = turn ? [...this.asks.values()].find((a) => a.chatId === turn.chatId) : undefined;
		if (!ask) throw new RequestError(409, "not_in_a_conversation", "This turn was not asked in a conversation: `yard conversation` and `yard proposal` work only there.");
		ask.turnId = turnId;
		return ask;
	}

	/** `yard conversation read <id> [--before <seq>] [--thread <id>] [--limit 50]`: older messages, recorded for the "Read:" line. */
	async read(caller: Caller, input: { conversation: string; before?: number; thread?: string; limit?: number }): Promise<{ conversation: string; lines: string[]; more: boolean }> {
		const { db } = this.deps;
		// The asker's membership decides, as for the first read: never a conversation they are not in.
		const conv = await readableConversation(db, caller.userId, input.conversation);
		if (conv.workspaceId !== caller.workspaceId) throw new RequestError(404, "conversation_not_found");
		const limit = Math.min(input.limit ?? 50, AGENT_READ_MAX);
		const rows = await db
			.select()
			.from(conversationMessage)
			.where(and(eq(conversationMessage.conversationId, conv.id), input.before ? lt(conversationMessage.seq, input.before) : undefined, input.thread ? or(eq(conversationMessage.id, input.thread), eq(conversationMessage.threadRootId, input.thread)) : undefined))
			.orderBy(desc(conversationMessage.seq))
			.limit(limit + 1);
		const more = rows.length > limit;
		const shown = rows.slice(0, limit).reverse();
		const names = await this.namesOf(shown.map((m) => m.userId));
		if (caller.kind === "turn") {
			const turn = this.deps.chats.turnOf(caller.ref);
			const ask = turn ? [...this.asks.values()].find((a) => a.chatId === turn.chatId) : undefined;
			if (ask) ask.reads.push({ conversation: conv.id, before: input.before ?? null, count: shown.length, ...(input.thread ? { thread: true } : {}) });
		}
		return { conversation: conv.id, lines: shown.map((m) => transcriptLine(m, names.get(m.userId) ?? "Someone")), more };
	}

	/** `yard proposal project|change --file <json>`: a card in the conversation the turn was asked in. */
	async propose(caller: Caller, input: { kind: "project" | "change"; payload: unknown }): Promise<{ id: string; state: string }> {
		if (caller.kind !== "turn") throw new RequestError(409, "not_in_a_conversation", "Proposals are posted by an agent asked in a conversation.");
		const ask = this.askOfTurn(caller.ref);
		const { db } = this.deps;
		const [conv] = await db.select().from(conversation).where(eq(conversation.id, ask.conversationId));
		if (!conv) throw new RequestError(404, "conversation_not_found");
		let payload: Record<string, unknown>;
		let owner: string | null = null;
		if (input.kind === "project") payload = ProjectProposal.parse(input.payload);
		else {
			const containerId = conv.containerId ?? (input.payload as { containerId?: string } | null)?.containerId;
			const change = ChangeProposal.parse({ ...(input.payload as object), containerId });
			const [ctr] = await db.select({ id: container.id, createdBy: container.createdBy, workspaceId: container.workspaceId }).from(container).where(eq(container.id, change.containerId));
			if (!ctr || ctr.workspaceId !== conv.workspaceId) throw new RequestError(404, "project_not_found");
			if (!ctr.createdBy || ctr.createdBy === ask.askerId) throw new RequestError(409, "own_project", "This is the asker's own project: work on it in its chat instead of suggesting a change.");
			payload = change;
			owner = ctr.createdBy;
		}
		const label = input.kind === "project" ? `Proposal: start the project “${String(payload.title)}”` : `Suggested change to this project: ${String(payload.title)}`;
		const card = await this.answer(conv, { threadRootId: ask.threadRootId, askerId: ask.askerId, provider: ask.provider, read: this.readOf(ask) }, label, caller.ref);
		const [row] = await db
			.insert(agentProposal)
			.values({ workspaceId: conv.workspaceId, messageId: card.id, kind: input.kind, payload, askedBy: ask.askerId, decidedByRequired: owner, targetKey: owner ? `project:${String(payload.containerId)}` : null, chatId: ask.chatId })
			.returning();
		// A rule of the owner's lets it through without asking; it still shows in the thread, with Undo.
		const final = row!.kind === "change" && (await this.ruleLets(row!, card)) ? await this.apply(row!, { byRule: true }) : row!;
		await this.reannounce(card.id);
		return { id: final.id, state: final.state };
	}

	/** `yard proposal update <id> --file <json>`: changes asked in the card's thread; the card shows what changed. */
	async update(caller: Caller, input: { id: string; payload: unknown }): Promise<{ id: string; state: string }> {
		const { db } = this.deps;
		const [row] = await db.select().from(agentProposal).where(eq(agentProposal.id, input.id));
		if (!row || row.askedBy !== caller.userId) throw new RequestError(404, "proposal_not_found");
		const [msg] = await db.select({ conversationId: conversationMessage.conversationId }).from(conversationMessage).where(eq(conversationMessage.id, row.messageId));
		await readableConversation(db, caller.userId, msg?.conversationId ?? "");
		const next = await this.edit(row, input.payload);
		return { id: next.id, state: next.state };
	}

	/** New fields for a proposal that waits: the old ones go to its history, for the diff. */
	async edit(row: ProposalRow, raw: unknown): Promise<ProposalRow> {
		if (row.state !== "proposed") throw new RequestError(409, "proposal_decided", "This proposal was already decided.");
		const payload = row.kind === "project" ? ProjectProposal.parse(raw) : row.kind === "change" ? ChangeProposal.parse({ ...(raw as object), containerId: row.payload.containerId }) : (raw as Record<string, unknown>);
		const [next] = await this.deps.db
			.update(agentProposal)
			.set({ payload, history: [...row.history, row.payload].slice(-20) })
			.where(eq(agentProposal.id, row.id))
			.returning();
		await this.reannounce(row.messageId);
		return next!;
	}

	/** Start project: made through the normal route, as the asker. The card becomes a live reference to it. */
	async confirm(row: ProposalRow, asker: UserRow): Promise<ProposalRow> {
		if (row.kind !== "project") throw new RequestError(409, "not_a_project", "Only a project proposal is started here.");
		if (row.state !== "proposed") throw new RequestError(409, "proposal_decided", "This proposal was already decided.");
		const { db, containers } = this.deps;
		const p = ProjectProposal.parse(row.payload);
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws) throw new RequestError(404, "workspace_not_found");
		const slugs = p.repos.map((r) => r.repo);
		const found = slugs.length ? await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), inArray(repo.slug, slugs))) : [];
		const missing = slugs.filter((s) => !found.some((f) => f.slug === s));
		if (missing.length) throw new RequestError(400, "repo_not_found", `This workspace has no repository ${missing.join(", ")}. Edit the proposal.`);
		const instructions = [
			p.description,
			p.context.length ? `\nContext:\n${p.context.map((c) => `- ${c}`).join("\n")}` : "",
			p.cycle ? `\nCycle: ${p.cycle}` : "",
			p.task ? `\nTask: ${p.task}` : "",
			p.reviewers.length ? `\nReviewers: ${p.reviewers.join(", ")}` : "",
			p.repos.some((r) => r.branch) ? `\nBranch: ${p.repos.map((r) => r.branch).filter(Boolean).join(", ")}` : "",
		].join("");
		const made = await containers.create(ws, asker, {
			title: p.title.slice(0, 80),
			instructions: instructions.trim(),
			start: true,
			flow: "spec",
			blockIds: [],
			...(p.repos.some((r) => r.checkout === "direct") ? { checkoutMode: "direct" as const } : {}),
			repos: p.repos.map((r) => ({ repoId: found.find((f) => f.slug === r.repo)!.id, mode: "worktree" as const })),
		} as never);
		const [next] = await db
			.update(agentProposal)
			.set({ state: "confirmed", targetKey: `project:${made.id}`, decidedAt: new Date() })
			.where(and(eq(agentProposal.id, row.id), eq(agentProposal.state, "proposed")))
			.returning();
		await this.reannounce(row.messageId);
		return next ?? row;
	}

	/** Cancel (the asker), or Decline (a change's owner): it stays as a one-line note. */
	async cancel(row: ProposalRow, by: string): Promise<ProposalRow> {
		if (row.state !== "proposed") throw new RequestError(409, "proposal_decided", "This proposal was already decided.");
		const declined = row.kind === "change" && row.decidedByRequired === by;
		const [next] = await this.deps.db
			.update(agentProposal)
			.set({ state: declined ? "declined" : "cancelled", decidedAt: new Date() })
			.where(eq(agentProposal.id, row.id))
			.returning();
		await this.reannounce(row.messageId);
		return next!;
	}

	/** The owner approves a suggested change, maybe with a standing rule for more of this person's. */
	async approve(row: ProposalRow, owner: UserRow, choice: ApproveChoice): Promise<ProposalRow> {
		if (row.kind !== "change" || row.decidedByRequired !== owner.id) throw new RequestError(404, "proposal_not_found");
		if (row.state !== "proposed") throw new RequestError(409, "proposal_decided", "This proposal was already decided.");
		const containerId = String(row.payload.containerId);
		const [msg] = await this.deps.db.select({ threadRootId: conversationMessage.threadRootId, id: conversationMessage.id }).from(conversationMessage).where(eq(conversationMessage.id, row.messageId));
		if (choice !== "once") await this.deps.db.insert(approvalRule).values({ containerId, ownerId: owner.id, forUserId: row.askedBy, scope: choice, threadRootId: choice === "project" ? null : (msg?.threadRootId ?? msg?.id ?? null) });
		return this.apply(row, { byRule: false });
	}

	/** Undo an applied change: the owner's agent is asked to take it back; the card says so. */
	async undo(row: ProposalRow, owner: UserRow): Promise<ProposalRow> {
		if (row.kind !== "change" || row.decidedByRequired !== owner.id) throw new RequestError(404, "proposal_not_found");
		if (row.state !== "applied") throw new RequestError(409, "not_applied", "Only an applied change can be undone.");
		const change = ChangeProposal.parse(row.payload);
		await this.toOwnersAgent(row, owner.id, [`Undo the change “${change.title}” you applied earlier (suggested by someone else's agent from a conversation, proposal \`${row.id}\`). Put the ${change.what} back as it was before it. The change was:`, "", "```diff", change.diff, "```"].join("\n"));
		const [next] = await this.deps.db
			.update(agentProposal)
			.set({ state: "cancelled", payload: { ...row.payload, undone: true }, decidedAt: new Date() })
			.where(eq(agentProposal.id, row.id))
			.returning();
		await this.reannounce(row.messageId);
		return next!;
	}

	/** Applies a change through the owner's agent, in the owner's own chat of the project (which keeps it in the project's history). */
	private async apply(row: ProposalRow, how: { byRule: boolean }): Promise<ProposalRow> {
		const change = ChangeProposal.parse(row.payload);
		const names = await this.namesOf([row.askedBy]);
		await this.toOwnersAgent(row, row.decidedByRequired!, [`Apply this change to the project's ${change.what}, suggested by ${names.get(row.askedBy) ?? "someone"}'s agent in a conversation and ${how.byRule ? "approved by one of your approval rules" : "approved by you"} (proposal \`${row.id}\`): ${change.title}`, "", change.summary, "", "```diff", change.diff, "```"].join("\n"));
		const [next] = await this.deps.db
			.update(agentProposal)
			.set({ state: "applied", payload: { ...row.payload, byRule: how.byRule }, decidedAt: new Date() })
			.where(eq(agentProposal.id, row.id))
			.returning();
		await this.reannounce(row.messageId);
		return next!;
	}

	private async toOwnersAgent(row: ProposalRow, ownerId: string, text: string): Promise<void> {
		const { db, chats } = this.deps;
		const containerId = String(row.payload.containerId);
		const [owner] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, ownerId));
		if (!owner) throw new RequestError(404, "owner_not_found");
		const chat = await chats.ensure(row.workspaceId, containerId, ownerId);
		await chats.send(chat, owner, { text }, "chat");
	}

	/** Does a rule of the owner's let this change through? "Ask once per thread": an earlier change of theirs in the thread was decided. */
	private async ruleLets(row: ProposalRow, card: MessageRow): Promise<boolean> {
		const { db } = this.deps;
		const containerId = String(row.payload.containerId);
		const rules = await db.select().from(approvalRule).where(and(eq(approvalRule.containerId, containerId), eq(approvalRule.ownerId, row.decidedByRequired!), isNull(approvalRule.revokedAt)));
		if (!rules.length) return false;
		const thread = card.threadRootId;
		let askedBefore = false;
		if (thread) {
			const earlier = await db
				.select({ id: agentProposal.id })
				.from(agentProposal)
				.innerJoin(conversationMessage, eq(conversationMessage.id, agentProposal.messageId))
				.where(and(eq(agentProposal.kind, "change"), eq(agentProposal.askedBy, row.askedBy), eq(conversationMessage.threadRootId, thread), inArray(agentProposal.state, ["applied"]), ne(agentProposal.id, row.id)))
				.limit(1);
			askedBefore = earlier.length > 0;
		}
		return ruleAllows(
			rules.map((r) => ({ forUserId: r.forUserId, scope: r.scope, threadRootId: r.threadRootId })),
			{ userId: row.askedBy, threadRootId: thread, askedBeforeInThread: askedBefore },
		);
	}

	/** The card's message again, to everyone who reads it, after its proposal changed. */
	private async reannounce(messageId: string): Promise<void> {
		const { db } = this.deps;
		const [msg] = await db.select().from(conversationMessage).where(eq(conversationMessage.id, messageId));
		const [conv] = msg ? await db.select().from(conversation).where(eq(conversation.id, msg.conversationId)) : [];
		if (!msg || !conv) return;
		const { announceMessage } = await import("./conversations.ts");
		await announceMessage(this.deps, conv, msg);
	}
}
