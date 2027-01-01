/**
 * Ask (plan W, W39): the right panel's conversation with the person's own agent. The API owns which conversation
 * that is (the caller's newest org channel named `ask` with only them in it) and what it is looking at (its linked
 * refs, the "Looking at" chips); questions go through the ordinary message route, where the conversation agents
 * answer `@claude`. "Open in Chat" promotes it: it gets a name, so it is an ordinary channel from then on.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AskOpen, AskPromote, AskSessionDto, ConversationDto } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { App } from "../app.ts";
import { conversation, conversationMember, project } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { conversationDtos, type ConversationRow } from "../lib/conversations.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

export const ASK_CHANNEL = "ask";

const tags = ["ask"];
const open = createRoute({ method: "post", path: "/orgs/{org}/ask", tags, summary: "The caller's Ask conversation (made on first use), told what the page shows", request: { params: z.object({ org: z.string() }), body: jsonBody(AskOpen) }, responses: { 200: jsonRes(AskSessionDto), ...errorResponses } });
const promote = createRoute({ method: "post", path: "/ask/{id}/promote", tags, summary: "Move an Ask conversation into Chat: it gets a name and stays", request: { params: z.object({ id: z.string() }), body: jsonBody(AskPromote) }, responses: { 200: jsonRes(ConversationDto), ...errorResponses } });

/** A channel name from a title: lower case, dashes, at most 60. */
export const channelName = (title: string): string =>
	title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60) || "ask-chat";

export function registerAskRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The caller's Ask channels in the org, newest first: named `ask`, theirs, only them in it. */
	const askChannels = async (orgId: string, me: string): Promise<ConversationRow[]> => {
		const rows = await db
			.select()
			.from(conversation)
			.where(and(eq(conversation.orgId, orgId), eq(conversation.kind, "channel"), eq(conversation.name, ASK_CHANNEL), eq(conversation.createdBy, me), isNull(conversation.archivedAt)))
			.orderBy(desc(conversation.createdAt));
		if (!rows.length) return [];
		const members = await db.select().from(conversationMember).where(inArray(conversationMember.conversationId, rows.map((r) => r.id)));
		return rows.filter((r) => {
			const of = members.filter((m) => m.conversationId === r.id);
			return of.length === 1 && of[0]!.userId === me;
		});
	};

	v1.openapi(open, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const me = scope.auth.user.id;
		const body = c.req.valid("json");
		const refs = [...new Set(body.lookingAt.map((r) => r.ref))];
		let row: ConversationRow | null | undefined = body.fresh ? null : ((await askChannels(scope.org.id, me))[0] ?? null);
		if (!row) {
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
			}
			// Nothing to ask in yet: the panel says so and the first question waits for a project.
			if (!projectId) return c.json({ conversation: null, lookingAt: refs }, 200);
			[row] = await db
				.insert(conversation)
				.values({ orgId: scope.org.id, workspaceId: projectId, kind: "channel", name: ASK_CHANNEL, visibility: "members", description: "Questions to my agent", linkedRefs: refs, createdBy: me })
				.returning();
			await db.insert(conversationMember).values({ conversationId: row!.id, userId: me });
		} else if (refs.join("\n") !== row.linkedRefs.join("\n")) {
			[row] = await db.update(conversation).set({ linkedRefs: refs }).where(eq(conversation.id, row.id)).returning();
		}
		const [dto] = await conversationDtos(db, [row!], me);
		return c.json({ conversation: dto!, lookingAt: row!.linkedRefs }, 200);
	});

	v1.openapi(promote, async (c) => {
		const me = requireAuth(c).user.id;
		const [row] = await db.select().from(conversation).where(eq(conversation.id, c.req.valid("param").id));
		if (!row) throw notFound("conversation_not_found");
		await requireOrgMember(c, row.orgId);
		const mine = (await askChannels(row.orgId, me)).some((r) => r.id === row.id);
		if (!mine) throw notFound("conversation_not_found");
		const title = c.req.valid("json").title;
		if (!title && row.name !== ASK_CHANNEL) throw new RequestError(409, "not_ask", "That conversation is already in Chat.");
		const [next] = await db
			.update(conversation)
			.set({ name: channelName(title ?? `ask-${new Date().toISOString().slice(0, 10)}`), description: title ?? "From Ask" })
			.where(eq(conversation.id, row.id))
			.returning();
		const [dto] = await conversationDtos(db, [next!], me);
		deps.broker.publish(`user:${me}`, "conversation.changed", dto);
		return c.json(dto!, 200);
	});
}
