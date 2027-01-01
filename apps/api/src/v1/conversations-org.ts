/**
 * Org-scoped conversations (plan W, W34): Chat lists every conversation of an org the caller may read (theirs, the
 * project channels of the projects they can open, channels open to the org), each project has its channel (made the
 * first time the org's list is read: default D1), a channel's settings (name, description, who may read it beyond
 * its members), and agents as members. The workspace routes in `conversations.ts` keep working unchanged.
 *
 * Visibility: `members` its members only; `project` anyone who can open its project; `org` every org member;
 * `client_shared` like `project` and, once client guests exist, also them (no guest role yet: they read nothing).
 */
import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, notFound, RequestError } from "@yard/shared";
import { AddConversationAgentBody, ConversationAgentList, ConversationDto, ConversationMePatch, ConversationPatch, CreateOrgConversationBody, Ok, OrgConversationQuery } from "@yard/shared/contract";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { Db } from "../db/client.ts";
import { agentAccount, conversation, conversationAgentMember, conversationMember, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { conversationDtos, type ConversationRow } from "../lib/conversations.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";

import { findMembership, requireOrgMember } from "../lib/scope.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { roleThroughKey, type ApiKeyAuth } from "../lib/api-keys.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["conversations"];
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });

const list = createRoute({ method: "get", path: "/orgs/{org}/conversations", tags, summary: "Every conversation of the org the caller may read, project channels included", request: { params: orgParam, query: OrgConversationQuery }, responses: { 200: jsonRes(z.array(ConversationDto)), ...errorResponses } });
const create = createRoute({ method: "post", path: "/orgs/{org}/conversations", tags, summary: "Start a DM or a channel at the org level", request: { params: orgParam, body: jsonBody(CreateOrgConversationBody) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/conversations/{id}", tags, summary: "A channel's name, description, visibility, links or archive", request: { params: idParam, body: jsonBody(ConversationPatch) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const agents = createRoute({ method: "get", path: "/conversations/{id}/agents", tags, summary: "The agents in a conversation", request: { params: idParam }, responses: { 200: jsonRes(ConversationAgentList), ...errorResponses } });
const agentAdd = createRoute({ method: "post", path: "/conversations/{id}/agents", tags, summary: "Add one of my agent accounts to a conversation", request: { params: idParam, body: jsonBody(AddConversationAgentBody) }, responses: { 200: jsonRes(ConversationAgentList), ...errorResponses } });
const agentRemove = createRoute({ method: "delete", path: "/conversations/{id}/agents/{account}", tags, summary: "Take an agent out of a conversation (who added it, or an org admin)", request: { params: idParam.extend({ account: z.string() }) }, responses: { 200: jsonRes(ConversationAgentList), ...errorResponses } });
const mePatch = createRoute({ method: "patch", path: "/conversations/{id}/me", tags, summary: "My own settings in a conversation (muted)", request: { params: idParam, body: jsonBody(ConversationMePatch) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });
const leave = createRoute({ method: "delete", path: "/conversations/{id}/me", tags, summary: "Leave a channel (it stays readable when its visibility lets me)", request: { params: idParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

interface Reader {
	userId: string;
	key?: ApiKeyAuth;
}

/** The project's channel (default D1): one per project, open to the project, linked to it. */
export async function ensureProjectChannel(db: Db, p: { id: string; orgId: string; slug: string; createdBy: string }): Promise<ConversationRow> {
	const ref = `project:${p.id}`;
	const find = () =>
		db
			.select()
			.from(conversation)
			.where(and(eq(conversation.workspaceId, p.id), eq(conversation.kind, "channel"), eq(conversation.visibility, "project"), sql`${conversation.linkedRefs} @> ${JSON.stringify([ref])}::jsonb`))
			.limit(1);
	const [found] = await find();
	if (found) return found;
	const [row] = await db.insert(conversation).values({ orgId: p.orgId, workspaceId: p.id, kind: "channel", name: p.slug, visibility: "project", linkedRefs: [ref], description: "The project's channel", createdBy: p.createdBy }).returning();
	return row!;
}

/** May the caller read this conversation (org scope)? Member, or its visibility lets them. */
async function mayRead(db: Db, who: Reader, conv: ConversationRow, member: boolean): Promise<boolean> {
	const m = await findMembership(db, who.userId, conv.orgId);
	if (!m || !roleThroughKey(who.key, m.org.id, m.role)) return false;
	if (member) return true;
	if (conv.visibility === "org") return true;
	if (conv.kind === "project" || conv.visibility === "project" || conv.visibility === "client_shared") return !!(await workspaceAccess(db, who.userId, conv.workspaceId, who.key));
	return false;
}

export function registerOrgConversationRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	const reader = (c: Context<AppEnv>): Reader => {
		const auth = requireAuth(c);
		return { userId: auth.user.id, key: auth.apiKey };
	};
	const isMember = async (convId: string, userId: string) => (await db.select({ u: conversationMember.userId }).from(conversationMember).where(and(eq(conversationMember.conversationId, convId), eq(conversationMember.userId, userId)))).length > 0;
	/** The conversation, if the caller may read it; else 404. */
	const readable = async (c: Context<AppEnv>, id: string) => {
		const who = reader(c);
		const [conv] = await db.select().from(conversation).where(eq(conversation.id, id));
		if (!conv) throw notFound("conversation_not_found");
		const member = await isMember(conv.id, who.userId);
		if (!(await mayRead(db, who, conv, member))) throw notFound("conversation_not_found");
		await requireFeatureOn(c, { orgId: conv.orgId, workspaceId: conv.workspaceId, userId: who.userId });
		return { conv, who, member };
	};
	const agentList = async (convId: string) => (await conversationDtos(db, (await db.select().from(conversation).where(eq(conversation.id, convId))) as ConversationRow[], ""))[0]?.agents ?? [];

	v1.openapi(list, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const me = scope.auth.user.id;
		const query = c.req.valid("query");
		const projects = await db.select({ id: project.id, orgId: project.orgId, slug: project.slug, createdBy: project.createdBy }).from(project).where(and(eq(project.orgId, scope.org.id), isNull(project.archivedAt)));
		const open: string[] = [];
		for (const p of projects) if (await workspaceAccess(db, me, p.id, scope.auth.apiKey)) open.push(p.id);
		for (const p of projects) if (open.includes(p.id)) await ensureProjectChannel(db, { ...p, createdBy: p.createdBy ?? me });
		const mine = new Set((await db.select({ id: conversationMember.conversationId }).from(conversationMember).where(eq(conversationMember.userId, me))).map((r) => r.id));
		const rows = await db
			.select()
			.from(conversation)
			.where(and(eq(conversation.orgId, scope.org.id), query.archived === "true" ? isNotNull(conversation.archivedAt) : isNull(conversation.archivedAt), query.kind ? eq(conversation.kind, query.kind) : undefined, query.project ? eq(conversation.workspaceId, query.project) : undefined));
		const visible = rows.filter((r) => mine.has(r.id) || r.visibility === "org" || ((r.kind === "project" || r.visibility === "project" || r.visibility === "client_shared") && open.includes(r.workspaceId)));
		const dtos = await conversationDtos(db, visible, me);
		dtos.sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));
		return c.json(dtos, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		if (scope.role === "viewer") throw new RequestError(403, "forbidden", "Viewers can read conversations but not start them.");
		const me = scope.auth.user.id;
		const body = c.req.valid("json");
		if (body.kind === "channel" && !body.name) throw new RequestError(400, "name_required", "A channel needs a name.");
		let projectId = body.projectId;
		if (projectId) {
			const access = await workspaceAccess(db, me, projectId, scope.auth.apiKey);
			if (!access || access.org.id !== scope.org.id) throw notFound("workspace_not_found");
		} else {
			for (const p of await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, scope.org.id), isNull(project.archivedAt))).orderBy(project.createdAt)) {
				if (await workspaceAccess(db, me, p.id, scope.auth.apiKey)) {
					projectId = p.id;
					break;
				}
			}
			if (!projectId) throw new RequestError(409, "no_project", "Conversations live in a project for now: make one first.");
		}
		const people = [...new Set([me, ...body.members])];
		for (const userId of people) if (userId !== me && !(await findMembership(db, userId, scope.org.id))) throw new RequestError(400, "not_a_member", "Everyone in a conversation must be in the organization.");
		const visibility = body.kind === "dm" ? "members" : body.visibility;

		const [row] = await db
			.insert(conversation)
			.values({ orgId: scope.org.id, workspaceId: projectId, kind: body.kind, name: body.kind === "channel" ? body.name!.replace(/^#/, "") : null, visibility, description: body.description ?? null, linkedRefs: body.linkedRefs ?? [], createdBy: me })
			.returning();
		await db.insert(conversationMember).values(people.map((userId) => ({ conversationId: row!.id, userId })));
		for (const userId of people) deps.broker.publish(`user:${userId}`, "conversation.changed", (await conversationDtos(db, [row!], userId))[0]);
		return c.json((await conversationDtos(db, [row!], me))[0]!, 200);
	});

	v1.openapi(patch, async (c) => {
		const { conv, who, member } = await readable(c, c.req.valid("param").id);
		if (conv.kind !== "channel") throw new RequestError(409, "not_a_channel", "Only channels have settings.");
		const m = await findMembership(db, who.userId, conv.orgId);
		const admin = isOrgAdmin(m?.role);
		const access = await workspaceAccess(db, who.userId, conv.workspaceId, who.key);
		if (!admin && (!member || !access || access.role === "viewer")) throw new RequestError(403, "forbidden", "Members of the channel who can edit its project change its settings.");
		const body = c.req.valid("json");
		const [next] = await db
			.update(conversation)
			.set({
				...(body.name !== undefined && { name: body.name.replace(/^#/, "") }),
				...(body.description !== undefined && { description: body.description }),
				...(body.visibility !== undefined && { visibility: body.visibility }),
				...(body.linkedRefs !== undefined && { linkedRefs: body.linkedRefs }),
				...(body.archived !== undefined && { archivedAt: body.archived ? new Date() : null }),
			})
			.where(eq(conversation.id, conv.id))
			.returning();
		const members = await db.select({ userId: conversationMember.userId }).from(conversationMember).where(eq(conversationMember.conversationId, conv.id));
		for (const { userId } of members) deps.broker.publish(`user:${userId}`, "conversation.changed", (await conversationDtos(db, [next!], userId))[0]);
		return c.json((await conversationDtos(db, [next!], who.userId))[0]!, 200);
	});

	v1.openapi(agents, async (c) => {
		const { conv } = await readable(c, c.req.valid("param").id);
		return c.json({ agents: await agentList(conv.id) }, 200);
	});

	v1.openapi(agentAdd, async (c) => {
		const { conv, who, member } = await readable(c, c.req.valid("param").id);
		if (!member) throw new RequestError(403, "forbidden", "Join the conversation to add an agent.");
		const [account] = await db.select().from(agentAccount).where(eq(agentAccount.id, c.req.valid("json").agentAccountId));
		// Only one's own accounts: an agent turn runs on its account's credentials.
		if (!account || account.userId !== who.userId) throw notFound("agent_account_not_found");
		await db.insert(conversationAgentMember).values({ conversationId: conv.id, agentAccountId: account.id, agentId: account.agentId, addedBy: who.userId }).onConflictDoNothing();
		return c.json({ agents: await agentList(conv.id) }, 200);
	});

	v1.openapi(agentRemove, async (c) => {
		const { id, account } = c.req.valid("param");
		const { conv, who } = await readable(c, id);
		const [row] = await db.select().from(conversationAgentMember).where(and(eq(conversationAgentMember.conversationId, conv.id), eq(conversationAgentMember.agentAccountId, account)));
		if (!row) throw notFound("agent_account_not_found");
		const m = await findMembership(db, who.userId, conv.orgId);
		if (row.addedBy !== who.userId && !isOrgAdmin(m?.role)) throw new RequestError(403, "forbidden");
		await db.delete(conversationAgentMember).where(and(eq(conversationAgentMember.conversationId, conv.id), inArray(conversationAgentMember.agentAccountId, [account])));
		return c.json({ agents: await agentList(conv.id) }, 200);
	});

	v1.openapi(mePatch, async (c) => {
		const { conv, who } = await readable(c, c.req.valid("param").id);
		const { muted } = c.req.valid("json");
		// A reader of an open channel who is not a member yet becomes one (as marking read does).
		await db
			.insert(conversationMember)
			.values({ conversationId: conv.id, userId: who.userId, muted })
			.onConflictDoUpdate({ target: [conversationMember.conversationId, conversationMember.userId], set: { muted } });
		const dto = (await conversationDtos(db, [conv], who.userId))[0]!;
		deps.broker.publish(`user:${who.userId}`, "conversation.changed", dto);
		return c.json(dto, 200);
	});

	v1.openapi(leave, async (c) => {
		const { conv, who, member } = await readable(c, c.req.valid("param").id);
		if (conv.kind !== "channel") throw new RequestError(409, "not_a_channel", "Only channels can be left.");
		if (member) await db.delete(conversationMember).where(and(eq(conversationMember.conversationId, conv.id), eq(conversationMember.userId, who.userId)));
		return c.json({ ok: true as const }, 200);
	});
}
