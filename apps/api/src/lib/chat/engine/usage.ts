import type { AgentLimits, AgentLimitWindow, ChatUsage } from "@yard/shared/contract";
import { isModProvider } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { agentLimitSnapshot, agentUsage, agentUsageLimit, chatMessage, chatQueue, container, workspace } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import { redact } from "@yard/shared/redact";
import { enforceCap } from "../../agent-usage.ts";
import { reportTurnRun } from "../../runs/chat-turns.ts";
import { ChatEngineQueue } from "./queue.ts";
import { type ChatRow, type QueueRow, usageKey, ASK_PREFIX, askText, usageText, usageCarryOn, type LiveTurn, type TurnEnd, withStatsLine, ranModel, shownModel } from "./helpers.ts";

/** AI usage: messages held while an account is out of it, and what each turn used. */
export abstract class ChatEngineUsage extends ChatEngineQueue {
	// ---- AI usage limits ---------------------------------------------------------------

	/** The usage limit kept under `key`, while it holds (a reset time that passed counts as lifted). */
	protected async limitOf(key: string): Promise<typeof agentUsageLimit.$inferSelect | null> {
		const [row] = await this.deps.db.select().from(agentUsageLimit).where(eq(agentUsageLimit.key, key));
		if (!row) return null;
		if (row.resetsAt && row.resetsAt.getTime() <= Date.now()) {
			void this.resumeUsage(key).catch(() => {});
			return null;
		}
		return row;
	}

	/** Puts a queue item back, waiting for `key`'s usage. Says so in the chat once, not for every message that waits. */
	protected async holdItem(row: ChatRow, item: QueueRow, key: string, resetsAt: Date | null, ask = false): Promise<void> {
		const { db } = this.deps;
		const heldBy = ask ? `${ASK_PREFIX}${key}` : key;
		await db.insert(chatQueue).values({ ...item, heldBy }).onConflictDoUpdate({ target: chatQueue.id, set: { heldBy, text: item.text, resumesTurnId: item.resumesTurnId } });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		const [last] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.chatId, row.id)).orderBy(desc(chatMessage.seq)).limit(1);
		if (!last?.meta?.usage?.held) await this.post(row, { role: "system", text: ask ? askText(resetsAt) : usageText(resetsAt), meta: { usage: { resetsAt: resetsAt?.toISOString() ?? null, held: true }, mode: item.mode } });
		if (ask) await this.setStatus(row, "awaiting_input");
	}

	/** True (and the item held) when the account the turn would run with is out of usage. `noOneLeft`: nobody else on its list is free. */
	protected async holdIfLimited(row: ChatRow, item: QueueRow, key: string, noOneLeft?: ResolvedAgent["noOneLeft"]): Promise<boolean> {
		const limit = await this.limitOf(key);
		if (!limit) return false;
		await this.holdItem(row, item, key, limit.resetsAt, noOneLeft === "ask");
		return true;
	}

	/**
	 * What a message put back by a usage limit does next. Someone else on its list is free: it goes back into the queue
	 * unheld, and the next turn walks past this account. Nobody is: it is held as the workspace says. `carryOn`: the
	 * turn got some of the work done, so what is held is a carry-on of that turn (its session has the message already),
	 * not the message again; the next agent on the list is handed the message as it was.
	 */
	protected async requeueOrHold(row: ChatRow, turn: LiveTurn, item: QueueRow, key: string, resetsAt: Date | null, carryOn = false): Promise<void> {
		const { agents, db } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		const next = ws ? await agents.resolve(turn.userId, this.choiceOf(item), await agents.defaultsFor(ws, ctr)).catch(() => null) : null;
		if (next && !next.noOneLeft && usageKey(turn.userId, next) !== key) {
			await db.insert(chatQueue).values({ ...item, heldBy: null }).onConflictDoUpdate({ target: chatQueue.id, set: { heldBy: null } });
			this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
			return;
		}
		const held = carryOn ? { ...item, text: usageCarryOn(item.resumesTurnId && !item.text ? "" : item.text), resumesTurnId: turn.turnId } : item;
		await this.holdItem(row, held, key, resetsAt, next?.noOneLeft === "ask");
	}

	protected async held(turn: LiveTurn, key: string): Promise<void> {
		const { db } = this.deps;
		const row = turn.chat;
		let resetsAt: Date | null = null;
		if (turn.error?.usageLimit) {
			// The error text may not say when usage is back; a window the CLI reported as rejected does.
			const rejected = turn.limits?.filter((w) => w.status === "rejected" && w.resetsAt).map((w) => w.resetsAt!).sort().at(-1);
			const when = turn.error.resetsAt ?? rejected;
			resetsAt = when ? new Date(when) : null;
			await db
				.insert(agentUsageLimit)
				.values({ key, userId: turn.userId, provider: turn.agent?.provider ?? "fake", resetsAt })
				.onConflictDoUpdate({ target: agentUsageLimit.key, set: { resetsAt } });
			this.scheduleResume(key, resetsAt);
			for (const other of this.live.values()) {
				if (other === turn || other.finished || other.queuedPosition === null || !other.agent || usageKey(other.userId, other.agent) !== key) continue;
				other.holdForUsage = key;
				other.cancelled = true;
				other.stream?.write({ type: "cancel" });
			}
		} else resetsAt = (await this.limitOf(key))?.resetsAt ?? null;

		if (turn.partial) turn.blocks.push(turn.partial);
		const text = redact(turn.blocks.join("\n\n")).trim();
		for (const a of turn.activity) if (!a.done) Object.assign(a, { done: true, ok: false });
		this.endSubagents(turn, true);
		// What the agent did get done before the limit is kept; the limit itself is not shown as its error.
		if (text || turn.activity.length) await this.post(row, { role: "agent", text: withStatsLine(turn, text), workspaceAgentId: turn.agent?.agentId, ruleId: turn.agent?.ruleId, effort: turn.agent?.effort, meta: { activity: turn.activity, ...(turn.subagents.length ? { subagents: turn.subagents } : {}), questions: [], ...(turn.agent ? { agent: { provider: turn.agent.provider, model: shownModel(turn) }, turnUsage: { ...turn.usage } } : {}), mode: turn.mode, turnId: turn.turnId } });
		this.live.delete(row.id);
		await this.setStatus(row, "idle");
		// Work done before the limit: at the reset the agent carries on from there (and resumes a multi-agent run it had going) rather than starting the message over.
		if (turn.item) await this.requeueOrHold(row, turn, turn.item, key, resetsAt, !!turn.error?.usageLimit && (!!text || turn.activity.length > 0));
		if (turn.agent && turn.error?.usageLimit) await this.recordUsage(turn, "error").catch(() => {});
		const end: TurnEnd = { chat: row, mode: turn.mode, userId: turn.userId, ok: false, cancelled: false, questions: [], error: null, todos: turn.todos, continues: false, held: true, ...this.turnRef(turn), background: [] };
		for (const hook of this.turnEnded) await hook(end).catch((err) => console.error(JSON.stringify({ tag: "turn_end_hook_failed", chatId: row.id, error: String(err) })));
	}

	protected readonly resumeTimers = new Map<string, ReturnType<typeof setTimeout>>();

	/** Resumes at the reset time when it is near; the sweep catches the rest (and what another process or a restart left). */
	protected scheduleResume(key: string, resetsAt: Date | null): void {
		const ms = resetsAt ? resetsAt.getTime() - Date.now() : null;
		if (ms === null || ms > 6 * 3_600_000) return;
		clearTimeout(this.resumeTimers.get(key));
		const timer = setTimeout(() => {
			this.resumeTimers.delete(key);
			void this.resumeUsage(key).catch(() => {});
		}, Math.max(0, ms) + 1_000);
		timer.unref?.();
		this.resumeTimers.set(key, timer);
	}

	/** Every account whose reset time passed. */
	async resumeDue(): Promise<void> {
		const due = await this.deps.db.select({ key: agentUsageLimit.key }).from(agentUsageLimit).where(and(isNotNull(agentUsageLimit.resetsAt), lte(agentUsageLimit.resetsAt, new Date())));
		for (const { key } of due) await this.resumeUsage(key);
	}

	/** Usage is back for `key`: its held messages go back into the queue, in order, and their chats say so. */
	async resumeUsage(key: string, by: "reset" | "person" = "reset"): Promise<number> {
		const { db } = this.deps;
		const plain = key.startsWith(ASK_PREFIX) ? key.slice(ASK_PREFIX.length) : key;
		await db.delete(agentUsageLimit).where(eq(agentUsageLimit.key, plain));
		// A message held for a person's choice (`crew_no_one_left` ask) stays until they make it.
		const freed = await db.update(chatQueue).set({ heldBy: null }).where(by === "person" ? inArray(chatQueue.heldBy, [plain, `${ASK_PREFIX}${plain}`]) : eq(chatQueue.heldBy, plain)).returning({ chatId: chatQueue.chatId });
		const chatIds = [...new Set(freed.map((f) => f.chatId))];
		for (const chatId of chatIds) {
			const row = await this.byId(chatId);
			if (!row) continue;
			// The line that offered Resume no longer does.
			const notices = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, chatId), sql`${chatMessage.meta}->'usage'->>'held' = 'true'`));
			for (const m of notices) await this.update(row, m.id, { text: "Your AI usage limit was reached. Usage is available again: the waiting messages are back in the queue.", meta: { ...m.meta, usage: { resetsAt: m.meta?.usage?.resetsAt ?? null, held: false } } });
			this.publish(row, "chat.queue", { chatId, queue: await this.queue(chatId) });
			void this.drain(chatId);
		}
		return chatIds.length;
	}

	/** The usage limit holding this chat's messages, if any, and whose message it holds: Resume in the chat lifts that one. */
	async heldKey(chatId: string): Promise<{ key: string; userId: string } | null> {
		const [item] = await this.deps.db.select({ heldBy: chatQueue.heldBy, userId: chatQueue.userId }).from(chatQueue).where(and(eq(chatQueue.chatId, chatId), isNotNull(chatQueue.heldBy))).limit(1);
		return item?.heldBy ? { key: item.heldBy, userId: item.userId } : null;
	}

	// ---- usage and plan limits ---------------------------------------------------------

	/** The account's plan-limit windows as last seen, those not reset since: what the turn's prompt says of usage left. */
	protected async usageLeft(key: string, userId: string, now = Date.now()): Promise<{ kind: string; usedPercent: number; resetsAt: string | null }[]> {
		const [snap] = await this.deps.db.select({ windows: agentLimitSnapshot.windows }).from(agentLimitSnapshot).where(and(eq(agentLimitSnapshot.key, key), eq(agentLimitSnapshot.userId, userId)));
		return (snap?.windows ?? []).flatMap((w) => (w.usedPercent === null || (w.resetsAt && Date.parse(w.resetsAt) <= now) ? [] : [{ kind: w.kind, usedPercent: w.usedPercent, resetsAt: w.resetsAt }]));
	}

	/** The account's plan-limit windows the CLI just reported: kept on the turn and for the account, and told to its owner. */
	protected async noteLimits(turn: LiveTurn, windows: AgentLimitWindow[]): Promise<void> {
		// Plan limits are an account's: a mod's agent has none.
		if (!turn.agent || !windows.length || isModProvider(turn.agent.provider)) return;
		const provider = turn.agent.provider;
		turn.limits = windows;
		const observedAt = new Date();
		const key = usageKey(turn.userId, turn.agent);
		await this.deps.db
			.insert(agentLimitSnapshot)
			.values({ key, userId: turn.userId, provider, windows, observedAt })
			.onConflictDoUpdate({ target: agentLimitSnapshot.key, set: { windows, observedAt, provider } })
			.catch((err) => console.error(JSON.stringify({ tag: "limit_snapshot_failed", chatId: turn.chat.id, error: String(err) })));
		const limits: AgentLimits = { provider, accountId: turn.agent.accountId ?? null, windows, observedAt: observedAt.toISOString() };
		// The person's own channel: someone else's plan limits are not theirs to see.
		this.deps.broker.publish(`user:${turn.userId}`, "agent.limits", { chatId: turn.chat.id, limits });
	}

	/**
	 * A chat's AI usage: its turns' tokens and cost, summed. `limits` (the latest plan-limit windows of the account the
	 * chat's owner runs with) only when `viewerId` is that owner.
	 */
	async usage(row: ChatRow, viewerId: string): Promise<ChatUsage> {
		const { db } = this.deps;
		const [sum] = await db
			.select({
				inputTokens: sql<number>`coalesce(sum(${agentUsage.inputTokens}), 0)::float8`,
				outputTokens: sql<number>`coalesce(sum(${agentUsage.outputTokens}), 0)::float8`,
				cacheReadTokens: sql<number>`coalesce(sum(${agentUsage.cacheReadTokens}), 0)::float8`,
				cacheWriteTokens: sql<number>`coalesce(sum(${agentUsage.cacheWriteTokens}), 0)::float8`,
				costUsd: sql<number | null>`sum(${agentUsage.costUsd})::float8`,
				turns: sql<number>`count(*)::int`,
			})
			.from(agentUsage)
			.where(eq(agentUsage.chatId, row.id));
		const totals = { inputTokens: Number(sum?.inputTokens ?? 0), outputTokens: Number(sum?.outputTokens ?? 0), cacheReadTokens: Number(sum?.cacheReadTokens ?? 0), cacheWriteTokens: Number(sum?.cacheWriteTokens ?? 0), costUsd: sum?.costUsd == null ? null : Number(sum.costUsd), turns: sum?.turns ?? 0 };
		let limits: AgentLimits | null = null;
		if (row.userId && row.userId === viewerId) {
			// The account the chat's last turn ran with.
			const [last] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->>'limitsKey' IS NOT NULL`)).orderBy(desc(chatMessage.seq)).limit(1);
			const key = last?.meta.limitsKey;
			const [snap] = key ? await db.select().from(agentLimitSnapshot).where(and(eq(agentLimitSnapshot.key, key), eq(agentLimitSnapshot.userId, row.userId))) : [];
			if (snap?.windows.length) limits = { provider: snap.provider, accountId: key!.includes(":") ? null : key!, windows: snap.windows, observedAt: snap.observedAt.toISOString() };
		}
		const [said] = await db
			.select({ meta: chatMessage.meta })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "agent"), sql`${chatMessage.meta}->'turnUsage'->>'contextTokens' IS NOT NULL`))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		const context = said?.meta.turnUsage?.contextTokens != null ? { tokens: said.meta.turnUsage.contextTokens, window: said.meta.turnUsage.contextWindow ?? null } : null;
		return { chatId: row.id, totals, limits, context };
	}

	/** One row per turn that ran an agent, for the admin panel's AI usage. */
	protected async recordUsage(turn: LiveTurn, ok: "ok" | "error" | "cancelled"): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, turn.chat.workspaceId));
		if (!ws || !turn.agent) return;
		await db.insert(agentUsage).values({
			orgId: ws.orgId,
			workspaceId: turn.chat.workspaceId,
			userId: turn.userId,
			chatId: turn.chat.id,
			provider: turn.agent.provider,
			// "auto"/"default" say nothing; otherwise what the CLI ran beats the alias it was given (or none, for the default).
			model: ranModel(turn),
			accountKind: turn.agent.apiKey || turn.agent.sealed?.kind === "apiKey" ? "key" : "signin",
			accountId: turn.agent.accountId,
			inputTokens: Math.round(turn.usage.inputTokens),
			outputTokens: Math.round(turn.usage.outputTokens),
			cacheReadTokens: Math.round(turn.usage.cacheReadTokens),
			cacheWriteTokens: Math.round(turn.usage.cacheWriteTokens),
			costUsd: turn.usage.costUsd,
			durationMs: Date.now() - turn.startedAt,
			ok,
		});
		await reportTurnRun(this.deps, turn, ok === "ok" ? "succeeded" : ok === "error" ? "failed" : "cancelled");
		// The turn that crossed a cap has finished; the next one picks again (a fallback, or it waits for the month).
		if (turn.agent.accountId) await enforceCap(db, turn.agent.accountId);
	}
}
