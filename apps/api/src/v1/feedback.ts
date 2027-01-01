import { createRoute, z } from "@hono/zod-openapi";
import { Feedback, FeedbackBody } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { chat, chatMessage, container, feedback, feedbackEntry, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth, requireInstanceAdmin } from "../middleware/auth.ts";
import { storeFeedback } from "../lib/feedback.ts";
import { connectedWorkspace, madeOf } from "../lib/feedback-inbox.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["feedback"];
const send = createRoute({ method: "post", path: "/feedback", tags, summary: "Send a request or a problem to this server's admins (and the Yard team when they send feedback on)", request: { body: jsonBody(FeedbackBody) }, responses: { 200: jsonRes(z.object({ id: z.string() })), ...errorResponses } });
const list = createRoute({ method: "get", path: "/admin/feedback", tags, summary: "Everything people sent, the inbox or the archived (instance admins)", request: { query: z.object({ archived: z.enum(["true", "false"]).default("false") }) }, responses: { 200: jsonRes(z.object({ feedback: z.array(Feedback) })), ...errorResponses } });

/**
 * Feedback from inside the app: the Feedback button in the headers, and an
 * agent's "suggest this" card.
 * Stored here for instance admins, and forwarded to FEEDBACK_WEBHOOK_URL
 * when that is set (a Slack or Discord incoming webhook, or anything that
 * takes a JSON POST).
 */
export function registerFeedbackRoutes(v1: App, deps: AppDeps): void {
	const { db, limiter } = deps;

	v1.openapi(send, async (c) => {
		const auth = requireAuth(c);
		await limiter.hit(`feedback:${auth.user.id}`, { max: 30, windowMs: 60 * 60_000 });
		const body = c.req.valid("json");
		// Pointers into a workspace are only kept when the sender can see it; otherwise they are dropped, not trusted.
		let workspaceId: string | null = null;
		let chatId: string | null = null;
		let messageId: string | null = null;
		if (body.workspaceId && (await workspaceAccess(db, auth.user.id, body.workspaceId))) workspaceId = body.workspaceId;
		if (workspaceId && body.chatId) {
			const [row] = await db.select({ id: chat.id, workspaceId: chat.workspaceId }).from(chat).where(eq(chat.id, body.chatId));
			if (row?.workspaceId === workspaceId) chatId = row.id;
		}
		if (chatId && body.messageId) {
			const [row] = await db.select({ id: chatMessage.id, chatId: chatMessage.chatId, meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.id, body.messageId));
			if (row?.chatId === chatId) messageId = row.id;
		}
		// The page and the screen size are kept as sent; ids only when the sender belongs where they point.
		let context: typeof feedback.$inferInsert.context = null;
		if (body.context) {
			// What the API fills in itself is never taken from the request.
			const { orgId, workspaceId: ctxWs, containerId, area: _area, runner: _runner, by: _by, ...rest } = body.context;
			const path = rest.path?.split(/[?#]/)[0];
			const ws = ctxWs && (await workspaceAccess(db, auth.user.id, ctxWs)) ? ctxWs : undefined;
			// A project id is kept only when it is a project of that workspace.
			const ctr = ws && containerId ? (await db.select({ id: container.id }).from(container).where(and(eq(container.id, containerId), eq(container.workspaceId, ws))))[0] : undefined;
			const inOrg = orgId ? (await db.select({ id: orgMember.orgId }).from(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.userId, auth.user.id))))[0] : undefined;
			context = { ...rest, ...(path ? { path } : {}), ...(inOrg ? { orgId } : {}), ...(ws ? { workspaceId: ws, ...(ctr ? { containerId: ctr.id } : {}) } : {}) };
			if (!workspaceId && ws) workspaceId = ws;
		}
		const row = await storeFeedback(deps, { user: auth.user, kind: body.kind, title: body.title, body: body.body, area: body.area, workspaceId, chatId, messageId, context });
		if (messageId) {
			// The card then shows "sent" for everyone looking at that message, after a reload too. Appended in one statement,
			// so two people sending at once both stay on the list.
			await db
				.update(chatMessage)
				.set({ meta: sql`jsonb_set(coalesce(${chatMessage.meta}, '{}'::jsonb), '{feedbackSent}', coalesce(${chatMessage.meta}->'feedbackSent', '[]'::jsonb) || to_jsonb(${row.id}::text))` })
				.where(eq(chatMessage.id, messageId));
		}
		return c.json({ id: row.id }, 200);
	});

	v1.openapi(list, async (c) => {
		requireInstanceAdmin(c);
		const { archived } = c.req.valid("query");
		const rows = await db
			.select({ f: feedback, author: { id: user.id, name: user.name, email: user.email } })
			.from(feedback)
			.leftJoin(user, eq(user.id, feedback.userId))
			.where(archived === "true" ? isNotNull(feedback.archivedAt) : isNull(feedback.archivedAt))
			.orderBy(desc(archived === "true" ? feedback.archivedAt : feedback.createdAt))
			.limit(500);
		// With a workspace connected, each item names its copy there and what was made from it.
		const ws = await connectedWorkspace(deps);
		const ids = rows.map(({ f }) => f.id);
		const copies = ws && ids.length ? await db.select({ id: feedbackEntry.id, feedbackId: feedbackEntry.feedbackId, made: feedbackEntry.made }).from(feedbackEntry).where(and(eq(feedbackEntry.workspaceId, ws.id), inArray(feedbackEntry.feedbackId, ids))) : [];
		const made = await madeOf(deps, copies);
		const entries = new Map(copies.map((copy) => [copy.feedbackId, { id: copy.id, made: made.get(copy.id) ?? [] }]));
		return c.json(
			{
				feedback: rows.map(({ f, author }) => ({ entry: entries.get(f.id) ?? null, id: f.id, kind: f.kind, title: f.title, body: f.body, author: author?.id ? author : null, workspaceId: f.workspaceId, chatId: f.chatId, messageId: f.messageId, status: f.status, archivedAt: f.archivedAt?.toISOString() ?? null, context: f.context ?? null, createdAt: f.createdAt.toISOString() })),
			},
			200,
		);
	});
}
