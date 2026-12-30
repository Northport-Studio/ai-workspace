import { createRoute, z } from "@hono/zod-openapi";
import { AgentAccount, AgentUsageView, isModProvider, SetAgentCapBody, type AgentAccountUsage, type AgentUsageWaiting } from "@yard/shared/contract";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { agentAccount, agentLimitSnapshot, agentUsageLimit, chat, chatQueue, container, workspaceAgent } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { capPercent, monthSpend, overCap, projectMonthSpend } from "../lib/agent-usage.ts";
import { toAgentAccount } from "../lib/agents.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["agent accounts"];

/** `ask:<key>`: held for a person's choice (the engine's `ASK_PREFIX`). */
const ASK = "ask:";

const view = createRoute({
	method: "get",
	path: "/workspaces/{ws}/agent-usage",
	tags,
	summary: "The caller's agent accounts with the plan limits each last reported and whether it ran out, and the workspace's chats where the caller's messages wait for a limit",
	request: { params: z.object({ ws: z.string() }) },
	responses: { 200: jsonRes(AgentUsageView), ...errorResponses },
});

const setCap = createRoute({
	method: "put",
	path: "/agent-accounts/{id}/cap",
	tags,
	summary: "Set or clear one of the caller's agent accounts' monthly spend cap, and whether its turns pause or fall back to the next account at it",
	request: { params: z.object({ id: z.string() }), body: jsonBody(SetAgentCapBody) },
	responses: { 200: jsonRes(AgentAccount), ...errorResponses },
});

export function registerAgentUsageRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(setCap, async (c) => {
		const auth = requireAuth(c);
		const id = c.req.valid("param").id;
		const row = await deps.agents.setCap(auth.user.id, id, c.req.valid("json"));
		return c.json(toAgentAccount(row, (await deps.agents.linksOf(auth.user.id)).get(row.id) ?? []), 200);
	});

	v1.openapi(view, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const userId = scope.auth.user.id;
		const now = Date.now();
		const [accounts, snaps, limits] = await Promise.all([
			db.select({ id: agentAccount.id, provider: agentAccount.provider, monthlyCapCents: agentAccount.monthlyCapCents, capAction: agentAccount.capAction }).from(agentAccount).where(eq(agentAccount.userId, userId)),
			db.select().from(agentLimitSnapshot).where(eq(agentLimitSnapshot.userId, userId)),
			db.select().from(agentUsageLimit).where(eq(agentUsageLimit.userId, userId)),
		]);
		// A reset time that passed counts as lifted, as the engine reads it.
		const ids = accounts.map((a) => a.id);
		const [spent, spentHere] = await Promise.all([monthSpend(db, ids), projectMonthSpend(db, scope.workspace.id, ids)]);
		const caps = new Map(accounts.map((a) => [a.id, a]));
		const holding = new Map(limits.filter((l) => !l.resetsAt || l.resetsAt.getTime() > now).map((l) => [l.key, l]));
		const keys = new Map<string, AgentAccountUsage>();
		const entry = (key: string, provider: AgentAccountUsage["provider"]): AgentAccountUsage => {
			const known = keys.get(key);
			if (known) return known;
			const limit = holding.get(key);
			const cap = caps.get(key);
			const month = spent.get(key) ?? 0;
			const made: AgentAccountUsage = {
				key,
				accountId: key.includes(":") ? null : key,
				provider,
				windows: [],
				observedAt: null,
				limited: !!limit,
				limitedUntil: limit?.resetsAt?.toISOString() ?? null,
				monthSpentCents: month,
				projectSpentCents: spentHere.get(key) ?? 0,
				monthlyCapCents: cap?.monthlyCapCents ?? null,
				capAction: cap ? (cap.capAction ?? "pause") : null,
				capPercent: cap ? capPercent(cap, month) : null,
				overCap: cap ? overCap(cap, month) : false,
			};
			keys.set(key, made);
			return made;
		};
		for (const a of accounts) entry(a.id, a.provider);
		for (const s of snaps) Object.assign(entry(s.key, s.provider), { windows: s.windows, observedAt: s.observedAt.toISOString() });
		for (const l of holding.values()) if (!isModProvider(l.provider)) entry(l.key, l.provider); // A mod's agent has no account to show.

		const held = await db
			.select({ chatId: chatQueue.chatId, heldBy: chatQueue.heldBy, blockTitle: chat.blockTitle, title: container.title, slug: container.slug })
			.from(chatQueue)
			.innerJoin(chat, eq(chat.id, chatQueue.chatId))
			.leftJoin(container, eq(container.id, chat.containerId))
			.where(and(eq(chat.workspaceId, scope.workspace.id), eq(chatQueue.userId, userId), isNotNull(chatQueue.heldBy)))
			.orderBy(chatQueue.createdAt);
		const agents = held.length ? await db.select({ id: workspaceAgent.id, name: workspaceAgent.name, provider: workspaceAgent.provider }).from(workspaceAgent).where(and(eq(workspaceAgent.workspaceId, scope.workspace.id), eq(workspaceAgent.enabled, true))).orderBy(workspaceAgent.position) : [];
		// Limits only the person's own rows name; one held by a key with no row (lifted meanwhile) still shows.
		const missing = [...new Set(held.map((h) => (h.heldBy ?? "").replace(ASK, "")))].filter((k) => k && !keys.has(k) && !k.includes(":"));
		const providers = new Map((missing.length ? await db.select({ id: agentAccount.id, provider: agentAccount.provider }).from(agentAccount).where(inArray(agentAccount.id, missing)) : []).map((a) => [a.id, a.provider]));

		const waiting = new Map<string, AgentUsageWaiting>();
		for (const h of held) {
			const raw = h.heldBy ?? "";
			const key = raw.startsWith(ASK) ? raw.slice(ASK.length) : raw;
			const known = waiting.get(h.chatId);
			if (known) {
				known.messages++;
				continue;
			}
			const provider = keys.get(key)?.provider ?? providers.get(key) ?? ((key.includes(":") ? key.split(":")[1] : "fake") as AgentAccountUsage["provider"]);
			const limit = holding.get(key);
			waiting.set(h.chatId, {
				chatId: h.chatId,
				title: h.title ?? h.blockTitle ?? null,
				projectSlug: h.slug ?? null,
				key,
				accountId: key.includes(":") ? null : key,
				provider,
				resetsAt: limit?.resetsAt?.toISOString() ?? null,
				messages: 1,
				ask: raw.startsWith(ASK),
				moveTo: agents.filter((a) => a.provider !== provider).map((a) => ({ agentId: a.id, name: a.name, provider: a.provider })),
			});
		}
		return c.json({ accounts: [...keys.values()], waiting: [...waiting.values()] }, 200);
	});
}
