/**
 * Agent runs as chats (`lib/chat/attach.ts`): the chats of an org's projects, of one item or of one automation; what
 * a chat is attached to; and making an item from one. A project the caller cannot open gives nothing; only the person
 * a chat belongs to changes what it is attached to.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AgentChatList, AgentChatQuery, AttachChatBody, Chat, ChatToItemBody } from "@yard/shared/contract";
import { and, asc, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { chatMessage, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { agentItem } from "../lib/agent-items.ts";
import { automationById } from "../lib/automations/index.ts";
import { agentChats, attachChat, automationTarget, detachChat, itemTarget } from "../lib/chat/attach.ts";
import { resolveItem } from "../lib/items/resolve.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { chatNames } from "../lib/runs/query.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { chatAccess, requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["chat"];
const idParam = z.object({ id: z.string() });

const list = createRoute({
	method: "get",
	path: "/orgs/{org}/agent-chats",
	tags,
	summary: "Agent runs as chats: your own, and everyone's that work on an item or an automation; working ones first",
	request: { params: z.object({ org: z.string() }), query: AgentChatQuery },
	responses: { 200: jsonRes(AgentChatList), ...errorResponses },
});
const attach = createRoute({ method: "post", path: "/chats/{id}/attach", tags, summary: "Attach a chat of your own to an item or an automation of its project: it is that thing's chat too", request: { params: idParam, body: jsonBody(AttachChatBody) }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const detach = createRoute({
	method: "delete",
	path: "/chats/{id}/attach/{object}",
	tags,
	summary: "Take a chat of your own off something; both stay",
	request: { params: idParam.extend({ object: z.string() }) },
	responses: { 200: jsonRes(Chat), ...errorResponses },
});
const toItem = createRoute({ method: "post", path: "/chats/{id}/item", tags, summary: "Make an item from a chat of your own and attach the chat to it", request: { params: idParam, body: jsonBody(ChatToItemBody) }, responses: { 200: jsonRes(Chat), ...errorResponses } });

export function registerAgentChatRoutes(v1: App, deps: AppDeps): void {
	const { db, chats } = deps;

	/** A chat of the caller's own, in a project they may edit; one they cannot open is not found. */
	async function own(c: Context<AppEnv>, id: string) {
		const row = await chats.byId(id);
		if (!row) throw notFound("chat_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, "edit").catch((err) => {
			throw err instanceof RequestError && err.status === 404 ? notFound("chat_not_found") : err;
		});
		if (!(await chatAccess(db, scope.auth.user.id, row, scope.auth.apiKey))) throw notFound("chat_not_found");
		if (row.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can attach it.");
		if (row.blockId || row.conversationId) throw new RequestError(409, "not_attachable", "This chat belongs to what it was made for.");
		return { row, scope };
	}

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const q = c.req.valid("query");
		const { user, apiKey } = scope.auth;
		const rows = await db.select({ id: project.id, key: project.key }).from(project).where(eq(project.orgId, scope.org.id));
		let projectIds: string[] = [];
		for (const p of rows) if (await workspaceAccess(db, user.id, p.id, apiKey)) projectIds.push(p.id);
		if (q.project) {
			const wanted = rows.find((p) => p.id === q.project || (!!p.key && p.key === q.project!.toUpperCase()));
			if (!wanted || !projectIds.includes(wanted.id)) throw notFound("project_not_found");
			projectIds = [wanted.id];
		}
		const item = q.item ? await resolveItem(db, scope.org.id, q.item, projectIds.length === 1 ? projectIds[0] : null) : null;
		if (q.item && (!item || !projectIds.includes(item.projectId))) throw notFound("item_not_found");
		const automation = q.automation ? await automationById(db, q.automation) : null;
		if (q.automation && (!automation?.projectId || !projectIds.includes(automation.projectId))) throw notFound("automation_not_found");
		return c.json({ chats: await agentChats(deps, { projectIds, viewerId: user.id, ...(item ? { itemId: item.id } : {}), ...(automation ? { objectId: automation.objectId } : {}), active: q.state === "active", limit: q.limit }) }, 200);
	});

	v1.openapi(attach, async (c) => {
		const { row, scope } = await own(c, c.req.valid("param").id);
		const body = c.req.valid("json");
		const target = body.item ? await itemTarget(db, scope.org.id, scope.workspace.id, body.item) : await automationTarget(db, scope.workspace.id, body.automation!);
		await attachChat(deps, row, target, { userId: scope.auth.user.id });
		return c.json(await chats.state(row), 200);
	});

	v1.openapi(detach, async (c) => {
		const { id, object } = c.req.valid("param");
		const { row } = await own(c, id);
		await detachChat(deps, row, object);
		return c.json(await chats.state(row), 200);
	});

	v1.openapi(toItem, async (c) => {
		const { row, scope } = await own(c, c.req.valid("param").id);
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		if (row.containerId) throw new RequestError(409, "has_item", "This chat works on an item already.");
		const body = c.req.valid("json");
		const title = body.title ?? (await chatNames(db, [row.id])).get(row.id) ?? "New task";
		// Without a description, what the person first asked for.
		const [first] = body.body === undefined ? await db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "user"))).orderBy(asc(chatMessage.seq)).limit(1) : [];
		const made = await agentItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, scope.auth.user, { title, body: body.body ?? first?.text ?? "", start: null });
		await attachChat(deps, row, await itemTarget(db, scope.org.id, scope.workspace.id, made.itemId), { userId: scope.auth.user.id, verb: "made" });
		return c.json(await chats.state(row), 200);
	});
}
