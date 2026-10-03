import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { Feedback, FeedbackBody } from "@yard/shared/contract";
import { desc, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { chat, chatMessage, feedback, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireAuth } from "../middleware/auth.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";

const tags = ["feedback"];
const send = createRoute({ method: "post", path: "/feedback", tags, summary: "Send a request or a problem to the people who build Yard", request: { body: jsonBody(FeedbackBody) }, responses: { 200: jsonRes(z.object({ id: z.string() })), ...errorResponses } });
const list = createRoute({ method: "get", path: "/admin/feedback", tags, summary: "Everything people sent (instance admins)", responses: { 200: jsonRes(z.object({ feedback: z.array(Feedback) })), ...errorResponses } });

/**
 * Feedback from inside the app, mostly from an agent's "suggest this" card.
 * Stored here for instance admins, and forwarded to FEEDBACK_WEBHOOK_URL
 * when that is set (a Slack or Discord incoming webhook, or anything that
 * takes a JSON POST).
 */
export function registerFeedbackRoutes(v1: App, deps: AppDeps): void {
	const { db, env, limiter } = deps;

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
		const [row] = await db.insert(feedback).values({ userId: auth.user.id, kind: body.kind, title: body.title, body: body.body, workspaceId, chatId, messageId }).returning();
		if (messageId) {
			// The card then shows "sent" for everyone looking at that message, after a reload too.
			const [message] = await db.select({ meta: chatMessage.meta }).from(chatMessage).where(eq(chatMessage.id, messageId));
			const meta = message?.meta ?? {};
			await db.update(chatMessage).set({ meta: { ...meta, feedbackSent: [...(meta.feedbackSent ?? []), row!.id] } }).where(eq(chatMessage.id, messageId));
		}
		if (env.FEEDBACK_WEBHOOK_URL) {
			const text = `${body.kind === "feature" ? "Feature request" : body.kind === "bug" ? "Problem" : "Feedback"} from ${auth.user.name} <${auth.user.email}>: ${body.title}${body.body ? `\n\n${body.body}` : ""}`;
			void fetch(env.FEEDBACK_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text, feedback: { id: row!.id, kind: body.kind, title: body.title, body: body.body, from: auth.user.email } }), signal: AbortSignal.timeout(10_000) }).catch((err) =>
				console.error(JSON.stringify({ tag: "feedback_forward_failed", error: String(err) })),
			);
		}
		return c.json({ id: row!.id }, 200);
	});

	v1.openapi(list, async (c) => {
		const auth = requireAuth(c);
		if (!auth.user.isAdmin) throw new RequestError(403, "forbidden", "Only instance admins can read feedback.");
		const rows = await db.select({ f: feedback, author: { id: user.id, name: user.name, email: user.email } }).from(feedback).leftJoin(user, eq(user.id, feedback.userId)).orderBy(desc(feedback.createdAt)).limit(500);
		return c.json(
			{
				feedback: rows.map(({ f, author }) => ({ id: f.id, kind: f.kind, title: f.title, body: f.body, author: author?.id ? author : null, workspaceId: f.workspaceId, chatId: f.chatId, messageId: f.messageId, createdAt: f.createdAt.toISOString() })),
			},
			200,
		);
	});
}
