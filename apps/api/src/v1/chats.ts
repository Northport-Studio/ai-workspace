import { createRoute, z } from "@hono/zod-openapi";
import { compareVersions, notFound, RequestError } from "@yard/shared";
import { compactedStart } from "@yard/shared/chat";
import { AGENT_CATALOG, BlockChatState, Chat, ChatMessage, ChatOverview, ChatQueueItem, ChatSummary, ChatTerminal, ChatUsage, ContinueChatBody, ContinueChatResult, CreateChatBody, EditQueuedBody, Ok, OpenBlockChatBody, OpenChatTerminalBody, SendChatBody } from "@yard/shared/contract";
import type { Context } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import type { App, AppEnv } from "../app.ts";
import { canvasSheet, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { sendableThreadsOf, markThreadsSent } from "../lib/comments.ts";
import { isSheetChat } from "../lib/chat/engine.ts";
import { agentSlug } from "../lib/crew.ts";
import { placeFieldsOf } from "../lib/chat/entities/of-body.ts";
import { draftMonitorsMessage, summaryPrompt } from "../lib/chat/prompt.ts";
import { askOnce } from "../lib/one-shot.ts";
import { monitorRefs } from "../lib/monitors/context.ts";
import { canvasPlace, placeLabel, sheetPlace } from "../lib/sheets.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { chatAccess, type Need, requireLive, requireWorkspace, satisfies, visibleSheets } from "../lib/workspace-scope.ts";
import { isInstanceAdmin } from "../middleware/auth.ts";
import { MIN_CONCURRENCY_VERSION } from "./runners.ts";

const tags = ["chat"];
const IdParam = z.object({ id: z.string() });

const ScopeQuery = z.object({ container: z.string().optional(), /** A canvas (`sht_…`): its own chats, which read that canvas whole and nothing else. */ canvas: z.string().max(40).optional() });
/** The chats of one doc (`doc`; `none`: those with no doc). */
const ListQuery = ScopeQuery.extend({ doc: z.union([z.literal("none"), z.string().regex(/^doc_[0-9a-z]{6,40}$/)]).optional() });
/** A new chat started from a doc: as the body, or as `?doc=`. */
const CreateQuery = ScopeQuery.extend({ doc: z.string().regex(/^doc_[0-9a-z]{6,40}$/).optional() });
const workspaceChat = createRoute({ method: "get", path: "/workspaces/{ws}/chat", tags, summary: "Your own chat in the workspace, or in one of its projects (made when you have none)", request: { params: z.object({ ws: z.string() }), query: ScopeQuery }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const list = createRoute({ method: "get", path: "/workspaces/{ws}/chats", tags, summary: "Everyone's chats in the workspace, or in one of its projects; of one doc", request: { params: z.object({ ws: z.string() }), query: ListQuery }, responses: { 200: jsonRes(z.object({ chats: z.array(ChatSummary) })), ...errorResponses } });
const all = createRoute({ method: "get", path: "/workspaces/{ws}/chats/all", tags, summary: "Every chat of the workspace the caller may read, each with the place it belongs to (All chats)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(z.object({ chats: z.array(ChatOverview) })), ...errorResponses } });
const create = createRoute({
	method: "post",
	path: "/workspaces/{ws}/chats",
	tags,
	summary: "Start another chat of your own in the workspace, or in one of its projects: a new tab (stored with the doc it was started from)",
	request: { params: z.object({ ws: z.string() }), query: CreateQuery, body: { content: { "application/json": { schema: CreateChatBody } }, required: false } }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const openBlockChat = createRoute({
	method: "post",
	path: "/workspaces/{ws}/block-chats",
	tags,
	summary: "The own chat of a block on a tab (a prototype, a stat), made when the block has none: one per block, whoever asks. It is an ordinary chat (same turns, messages and tool calls) that is not among the workspace's chat tabs",
	request: { params: z.object({ ws: z.string() }), body: jsonBody(OpenBlockChatBody) },
	responses: { 200: jsonRes(Chat), ...errorResponses },
});
const listBlockChats = createRoute({
	method: "get",
	path: "/workspaces/{ws}/block-chats",
	tags,
	summary: "How the blocks' own chats are doing, on the tabs you may open: whether the agent works and what it is doing right now. `sheet`: one tab only (`first` for the first tab). Changes arrive as `block-chat.changed` on the workspace's channel",
	request: { params: z.object({ ws: z.string() }), query: z.object({ sheet: z.string().max(40).optional() }) },
	responses: { 200: jsonRes(z.object({ chats: z.array(BlockChatState) })), ...errorResponses },
});
const close = createRoute({ method: "delete", path: "/chats/{id}", tags, summary: "Close a chat of your own: its tab goes away, its messages are kept", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const clear = createRoute({ method: "post", path: "/chats/{id}/clear", tags, summary: "Clear a chat of your own: it is closed and an empty one takes its place, so the agent starts fresh", request: { params: IdParam }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const fork = createRoute({
	method: "post",
	path: "/chats/{id}/fork",
	tags,
	summary: "Write into someone else's chat: starts a chat of your own that quotes theirs, and sends the message there",
	request: { params: IdParam, body: jsonBody(SendChatBody) },
	responses: { 200: jsonRes(z.object({ chat: Chat, item: ChatQueueItem })), ...errorResponses },
});
const continueChat = createRoute({
	method: "post",
	path: "/chats/{id}/continue",
	tags,
	summary:
		"Summarize and continue someone else's chat: your agent summarizes it (one question, no tools, on your own agent account; Claude Code only, else 409 `agent_unsupported`) into a new chat of your own that starts from the summary, then `text` is sent there. 409 `your_chat` on a chat of your own.",
	request: { params: IdParam, body: jsonBody(ContinueChatBody) },
	responses: { 200: jsonRes(ContinueChatResult), ...errorResponses },
});
const openTerminal = createRoute({
	method: "post",
	path: "/chats/{id}/terminal",
	tags,
	summary:
		"Open the chat's agent as its own CLI (Claude Code, Codex) in a terminal session that carries the chat's conversation on: its owner types in it, other editors watch, and the chat follows it. Answers the live session's terminal if there is one. Only the chat's owner. While a headless turn runs nothing is stopped: the answer is `pending` with a null `terminalId`, and the session opens once the turn is over (`Chat.terminalPending`; `DELETE` takes the request back).",
	request: { params: IdParam, body: jsonBody(OpenChatTerminalBody) },
	responses: { 200: jsonRes(ChatTerminal), ...errorResponses },
});
const endTerminal = createRoute({ method: "delete", path: "/chats/{id}/terminal", tags, summary: "End the chat's terminal session: the agent's CLI is hung up on, and the next message carries the conversation on. One asked for while a turn runs (`pending`) no longer opens.", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ ended: z.boolean() })), ...errorResponses } });
const get = createRoute({ method: "get", path: "/chats/{id}", tags, summary: "A chat: recent messages, what is queued, and the turn in progress", request: { params: IdParam }, responses: { 200: jsonRes(Chat), ...errorResponses } });
const older = createRoute({ method: "get", path: "/chats/{id}/messages", tags, summary: "Older messages", request: { params: IdParam, query: z.object({ before: z.coerce.number().int().positive() }) }, responses: { 200: jsonRes(z.object({ messages: z.array(ChatMessage), hasMore: z.boolean() })), ...errorResponses } });
const send = createRoute({ method: "post", path: "/chats/{id}/messages", tags, summary: "Send a message to the agent (queued if it is busy)", request: { params: IdParam, body: jsonBody(SendChatBody) }, responses: { 200: jsonRes(ChatQueueItem), ...errorResponses } });
const unqueue = createRoute({ method: "delete", path: "/chats/{id}/queue/{item}", tags, summary: "Take back a message that has not started", request: { params: IdParam.extend({ item: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const editQueued = createRoute({
	method: "patch",
	path: "/chats/{id}/queue/{item}",
	tags,
	summary: "Change the words of a message that has not started; it keeps its place in the queue. Its author or the chat's owner. 409 `queue_item_taken` once the turn took it (or it is on its way into the running turn), 409 `cannot_edit` for an item Yard queued itself.",
	request: { params: IdParam.extend({ item: z.string() }), body: jsonBody(EditQueuedBody) },
	responses: { 200: jsonRes(ChatQueueItem), ...errorResponses },
});
const steer = createRoute({
	method: "post",
	path: "/chats/{id}/queue/{item}/steer",
	tags,
	summary: "Push a message that has not started into the running turn: the agent reads it at its next step, without stopping. `steered` is false when the runner could not take it now; it then stays queued and runs next. 409 `cannot_steer` when the turn or the message cannot be steered (the turn waits in the runner's queue, its agent takes no messages while it works, the message is held or not a chat message). Same access as taking the message back.",
	request: { params: IdParam.extend({ item: z.string() }) },
	responses: { 200: jsonRes(z.object({ steered: z.boolean() })), ...errorResponses },
});
const clearQueue = createRoute({ method: "delete", path: "/chats/{id}/queue", tags, summary: "Clear the messages that have not started (an owner clears everyone's, anyone else their own)", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ removed: z.number().int() })), ...errorResponses } });
const cancel = createRoute({ method: "post", path: "/chats/{id}/cancel", tags, summary: "Stop the running turn; with none, the work the agent left running in the box (a project's through its own Stop)", request: { params: IdParam }, responses: { 200: jsonRes(z.object({ stopped: z.boolean() })), ...errorResponses } });
const stopSubagent = createRoute({
	method: "post",
	path: "/chats/{id}/subagents/{subagentId}/stop",
	tags,
	summary: "Stop one subagent of the running turn (by the id of the tool call that launched it); the turn goes on. `stopped` is false when it does not run, or its agent CLI cannot stop it alone.",
	request: { params: z.object({ id: z.string(), subagentId: z.string().max(200) }) },
	responses: { 200: jsonRes(z.object({ stopped: z.boolean() })), ...errorResponses },
});
const stopBackground = createRoute({
	method: "post",
	path: "/chats/{id}/background/{processId}/stop",
	tags,
	summary: "Stop one process the agent left running in the box (SIGTERM, then SIGKILL after a grace period); the others go on. Once none runs, the agent resumes in this chat. `stopped` is false when it had already ended.",
	request: { params: z.object({ id: z.string(), processId: z.string().max(300) }) },
	responses: { 200: jsonRes(z.object({ stopped: z.boolean() })), ...errorResponses },
});
const startNow = createRoute({
	method: "post",
	path: "/chats/{id}/start-now",
	tags,
	summary: "Start the turn that waits in the runner's queue now, over the runner's limit (on an official runner: instance admins only). While it waits for the runner's load, only with `confirmLoad=true` (the person saw the warning); otherwise 409 `runner_overloaded`.",
	request: { params: IdParam, query: z.object({ confirmLoad: z.enum(["true", "false"]).optional() }) },
	responses: { 200: jsonRes(z.object({ started: z.boolean() })), ...errorResponses },
});

const retry = createRoute({ method: "post", path: "/chats/{id}/retry", tags, summary: "Send again what the chat's last turn was asked, after it ended in an error; it carries on from the conversation so far", request: { params: IdParam }, responses: { 200: jsonRes(ChatQueueItem), ...errorResponses } });
const resume = createRoute({
	method: "post",
	path: "/chats/{id}/resume",
	tags,
	summary:
		"Carry on the chat's last turn after the runner went offline while the agent was working: the agent picks up where it left off; the message is not sent again. Queued, so it waits for an offline runner. 409 `nothing_to_resume` when the last turn was not cut off.",
	request: { params: IdParam },
	responses: { 200: jsonRes(z.object({ queue: z.array(ChatQueueItem) })), ...errorResponses },
});
const usage = createRoute({
	method: "get",
	path: "/chats/{id}/usage",
	tags,
	summary: "The chat's AI usage: its turns' tokens and cost, and, for the chat's owner only, the latest plan limits their agent account reported",
	request: { params: IdParam },
	responses: { 200: jsonRes(ChatUsage), ...errorResponses },
});
const resumeUsage = createRoute({
	method: "post",
	path: "/chats/{id}/resume-usage",
	tags,
	summary: "Usage is available again for the agent account holding this chat's messages: they, and the account's other held messages, go back into the queue",
	request: { params: IdParam },
	responses: { 200: jsonRes(z.object({ chats: z.number().int() })), ...errorResponses },
});

export function registerChatRoutes(v1: App, deps: AppDeps): void {
	const { chats, containers, links, agents, limiter, db } = deps;

	/** Blocks of a canvas cannot be context one by one: the canvas is the unit (`contextCanvases`). */
	async function refuseCanvasBlocks(workspaceId: string, body: z.infer<typeof SendChatBody>) {
		const ids = [...new Set([...(body.blocks ?? []).flatMap((b) => (b.sheetId ? [b.sheetId] : [])), ...(body.contextBlockIds?.length && body.sheetId ? [body.sheetId] : [])])];
		if (!ids.length) return;
		const found = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(and(eq(canvasSheet.workspaceId, workspaceId), eq(canvasSheet.kind, "canvas"), inArray(canvasSheet.id, ids))).limit(1);
		if (found.length) throw new RequestError(400, "canvas_blocks_not_context", "A canvas is given as context whole. Its blocks cannot be picked one by one.");
	}

	/**
	 * A chat is reached through its workspace, and through the sheet it lives on: no access to either, no
	 * chat (404, the same answer as for a chat that does not exist).
	 */
	async function open(c: Context<AppEnv>, chatId: string, need: Need) {
		const row = await chats.byId(chatId);
		if (!row) {
			// Same answer as for someone else's chat.
			throw new RequestError(404, "chat_not_found");
		}
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		const standing = await chatAccess(db, scope.auth.user.id, row, scope.auth.apiKey);
		if (!standing) throw new RequestError(404, "chat_not_found");
		if (!satisfies(standing.chatRole, need)) throw new RequestError(403, "forbidden", "You have view-only access to this chat.");
		return { row, scope };
	}

	/** The container a `?container=` names, checked against the workspace (another workspace's is not found). */
	async function containerIn(workspaceId: string, containerId: string | undefined): Promise<string | null> {
		if (!containerId) return null;
		const ctr = await containers.byId(containerId);
		if (!ctr || ctr.workspaceId !== workspaceId) throw new RequestError(404, "container_not_found");
		return ctr.id;
	}

	/** A canvas of this workspace the person may open (a `canvas` sheet): its id, else 404. Undefined: no canvas asked for. */
	async function canvasIn(workspaceId: string, userId: string, canvasId: string | undefined): Promise<string | null> {
		if (!canvasId) return null;
		const found = await canvasPlace(db, userId, workspaceId, canvasId);
		if (!found) throw new RequestError(404, "canvas_not_found", "This canvas is gone, or you may not open it.");
		return canvasId;
	}

	/** A sheet of this workspace the person may open, named as the document a doc is kept in; any other is not found. */
	async function sheetIn(workspaceId: string, userId: string, sheetId: string): Promise<void> {
		if (!(await sheetPlace(db, userId, workspaceId, sheetId))) throw new RequestError(404, "sheet_not_found");
	}

	/** A chat is closed or cleared by the person it belongs to, while its project (if it is in one) is still there. */
	async function own(c: Context<AppEnv>, chatId: string) {
		const { row, scope } = await open(c, chatId, "edit");
		// An investigation's chat lives and ends with its tab.
		if (isSheetChat(row)) throw new RequestError(409, "investigation_chat", "This chat belongs to an investigation. Delete its tab to close it.");
		if (row.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can close or clear it.");
		return { row, scope };
	}

	/**
	 * Only a chat's owner carries it on: its turns run on their agent account. Anyone else starts a chat of their own from
	 * it (`fork`, `continue`); a chat whose owner is gone takes no more messages. A block's chat and an investigation's are
	 * the block's and the tab's, not a person's: everyone who may edit writes in them.
	 */
	function requireOwner(row: Awaited<ReturnType<typeof chats.byId>> & {}, userId: string) {
		if (row.blockId || isSheetChat(row)) return;
		if (row.userId !== userId) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can continue it. Summarize it into a chat of your own instead.");
	}

	/** What kind of turn a message in this chat becomes. */
	async function modeOf(row: Awaited<ReturnType<typeof chats.byId>> & {}) {
		let mode: "chat" | "spec-draft" | "implement" = "chat";
		let ctr: Awaited<ReturnType<typeof containers.byId>> = null;
		if (row.containerId) {
			ctr = await containers.byId(row.containerId);
			if (!ctr) throw new RequestError(409, "container_deleted", "This project was deleted. Its chat is read-only.");
			if (ctr.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Its chat is read-only until it is reopened.");
			mode = containers.modeFor(ctr, await chats.lastAgentMode(row));
		}
		return { mode, ctr };
	}

	v1.openapi(workspaceChat, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const containerId = await containerIn(scope.workspace.id, c.req.valid("query").container);
		const canvasId = containerId ? null : await canvasIn(scope.workspace.id, scope.auth.user.id, c.req.valid("query").canvas);
		return c.json(await chats.state(await chats.ensure(scope.workspace.id, containerId, scope.auth.user.id, canvasId)), 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const query = c.req.valid("query");
		const containerId = await containerIn(scope.workspace.id, query.container);
		const canvasId = containerId ? null : await canvasIn(scope.workspace.id, scope.auth.user.id, query.canvas);
		const listed = await chats.list(scope.workspace.id, containerId, scope.auth.user.id, { doc: query.doc, ...(canvasId ? { canvas: canvasId } : {}) });
		// Chats of sheets this person may not open are not listed (a project's chats have none).
		const viewer = { workspaceId: scope.workspace.id, role: scope.role };
		const sheets = new Set((await visibleSheets(db, scope.auth.user.id, viewer)).map((s) => s.sheet.id));
		return c.json({ chats: listed.filter((chat) => !chat.sheetId || sheets.has(chat.sheetId)) }, 200);
	});

	v1.openapi(all, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		// The sheets of the workspace (every one is open to its members): a chat on one that is gone is not listed.
		const sheets = new Map((await visibleSheets(db, scope.auth.user.id, { workspaceId: scope.workspace.id, role: scope.role })).map((s) => [s.sheet.id, s.sheet.name]));
		return c.json({ chats: await chats.overview(scope.workspace.id, scope.auth.user.id, sheets) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const query = c.req.valid("query");
		const containerId = await containerIn(scope.workspace.id, query.container);
		// The body is optional: a new tab with nothing more says nothing.
		const raw = await c.req.json().catch(() => ({}));
		const parsed = CreateChatBody.safeParse(raw ?? {});
		if (!parsed.success) throw new RequestError(400, "invalid_body", "The doc or title of the new chat is not valid.");
		const docId = parsed.data.docId ?? query.doc;
		const store = docId ? parsed.data.sheetId : undefined;
		if (store && !containerId) await sheetIn(scope.workspace.id, scope.auth.user.id, store);
		const canvasId = containerId ? null : await canvasIn(scope.workspace.id, scope.auth.user.id, parsed.data.canvasId ?? query.canvas);
		const place = containerId ? {} : { ...(docId ? { docId } : {}), ...(store ? { sheetId: store } : {}), ...(canvasId ? { canvasId } : {}), ...(parsed.data.title ? { title: parsed.data.title } : {}) };
		return c.json(await chats.state(await chats.create(scope.workspace.id, containerId, scope.auth.user.id, place)), 200);
	});

	v1.openapi(openBlockChat, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		// The tab is checked against the workspace and the person: another workspace's, or one they may not open, is not found.
		const place = await sheetPlace(db, scope.auth.user.id, scope.workspace.id, body.sheetId ?? null);
		if (!place) throw new RequestError(404, "sheet_not_found");
		return c.json(await chats.state(await chats.ensureBlock(scope.workspace.id, place.sheetId, body.blockId, scope.auth.user.id, body.title)), 200);
	});

	v1.openapi(listBlockChats, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ chats: await chats.blocks.list(scope.workspace.id, { userId: scope.auth.user.id, role: scope.role }, c.req.valid("query").sheet) }, 200);
	});

	v1.openapi(close, async (c) => {
		const { row } = await own(c, c.req.valid("param").id);
		await chats.shut(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(clear, async (c) => {
		const { row, scope } = await own(c, c.req.valid("param").id);
		return c.json(await chats.state(await chats.clear(row, scope.auth.user.id)), 200);
	});

	v1.openapi(get, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json(await chats.state(row), 200);
	});

	v1.openapi(older, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view");
		return c.json(await chats.messages(row.id, c.req.valid("query").before), 200);
	});

	v1.openapi(send, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		// Only the owner writes in their chat: it runs on their agent account. Anyone else starts one of their own from it.
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		requireOwner(row, scope.auth.user.id);
		requireLive(scope, (id) => links.isOnline(id));
		// Blocks, docs, canvases and monitors given as things go where the turn decides on them.
		const body = placeFieldsOf(c.req.valid("json"));
		const { mode, ctr } = await modeOf(row);
		// A message that starts with `@name` is for that agent of the workspace.
		const mentioned = !body.agentId && !body.provider ? body.text.match(/^@([\w.-]+)/)?.[1] : undefined;
		if (mentioned) {
			const agent = (await deps.crew.agents(scope.workspace.id)).find((a) => a.enabled && agentSlug(a.name) === agentSlug(mentioned));
			if (agent) body.agentId = agent.id;
		}
		// Told now, rather than as a failed turn a moment later.
		const resolved = await agents.resolve(scope.auth.user.id, body, await agents.defaultsFor(scope.workspace, ctr));
		// "Send to <agent>" on diff comments: only this project's diff threads, recorded as sent once the message is queued.
		const threadIds = [...new Set(body.commentThreads ?? [])];
		if (threadIds.length && (!ctr || (await sendableThreadsOf(deps, ctr.id, threadIds)).length !== threadIds.length)) throw notFound("comment_thread_not_found");
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		// The first message in a project created without starting is what starts it.
		if (ctr?.unstarted) await containers.begin(ctr, scope.auth.user);
		const plain = !ctr && !row.blockId;
		// The document a message's doc is kept in must be one of this workspace the sender may open.
		if (plain && body.docId && body.sheetId) await sheetIn(scope.workspace.id, scope.auth.user.id, body.sheetId);
		// A canvas is context whole (`contextCanvases`): none of its blocks is picked singly.
		if (plain) await refuseCanvasBlocks(scope.workspace.id, body);
		// Monitors named as context ("Ask the agent to check") must be this workspace's.
		const monitorIds = row.blockId ? [] : [...new Set(body.monitorIds ?? [])];
		if (monitorIds.length && (await monitorRefs(deps, scope.workspace.id, monitorIds)).length !== monitorIds.length) throw new RequestError(404, "monitor_not_found", "One of the monitors given as context is not in this workspace.");
		// "Draft monitors": the chat shows one sentence naming what was asked and where it goes; the turn's prompt carries the instructions.
		const draftMonitors = row.blockId ? null : (body.draftMonitors ?? null);
		const text = draftMonitors ? draftMonitorsMessage({ ...draftMonitors, where: await placeLabel(db, scope.auth.user.id, scope.workspace.id, body.sheetId ?? null) }) : body.text;
		// Blocks named with their tab are read from their own tabs when the turn starts (a tab the sender may not open gives nothing).
		const item = await chats.send(row, scope.auth.user, { ...body, text, draftMonitors, monitorIds, contextBlocks: body.blocks ?? [] }, mode);
		if (ctr && threadIds.length) {
			const agent = resolved.agentName ?? AGENT_CATALOG.find((a) => a.provider === resolved.provider)?.name ?? "the agent";
			await markThreadsSent(deps, ctr.id, threadIds, { by: scope.auth.user.id, agent, chatId: row.id, messageId: item.id });
		}
		return c.json(item, 200);
	});

	v1.openapi(fork, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		// Blocks, docs, canvases and monitors given as things go where the turn decides on them.
		const body = placeFieldsOf(c.req.valid("json"));
		const { mode, ctr } = await modeOf(row);
		await agents.resolve(scope.auth.user.id, body, await agents.defaultsFor(scope.workspace, ctr));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		if (!ctr && !row.blockId && body.docId && body.sheetId) await sheetIn(scope.workspace.id, scope.auth.user.id, body.sheetId);
		if (!ctr && !row.blockId) await refuseCanvasBlocks(scope.workspace.id, body);
		const made = await chats.fork(row, scope.auth.user);
		if (ctr?.unstarted) await containers.begin(ctr, scope.auth.user);
		const item = await chats.send(made, scope.auth.user, { ...body, contextBlocks: body.blocks ?? [] }, mode);
		return c.json({ chat: await chats.state(made), item }, 200);
	});

	v1.openapi(continueChat, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		if (row.userId === scope.auth.user.id) throw new RequestError(409, "your_chat", "This is your own chat. Write in it, or use /compact.");
		const runnerId = requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		const choice = { provider: body.provider, model: body.model, effort: body.effort };
		const { mode, ctr } = await modeOf(row);
		await agents.resolve(scope.auth.user.id, choice, await agents.defaultsFor(scope.workspace, ctr));
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		// Asked before anything is made: a caller whose agent cannot answer without tools (`agent_unsupported`) gets the plain fork instead.
		const summary = (await askOnce(deps, { runnerId, workspaceId: scope.workspace.id, userId: scope.auth.user.id, prompt: summaryPrompt(await chats.transcript(row)), choice, timeoutMs: 180_000 })).text;
		const made = await chats.fork(row, scope.auth.user);
		if (ctr?.unstarted) await containers.begin(ctr, scope.auth.user);
		// Shaped as `/compact` starts its next chat: the summary is the first message, the caller's own after it.
		await chats.send(made, scope.auth.user, { text: compactedStart(summary), ...choice }, mode);
		if (body.text) await chats.send(made, scope.auth.user, { text: body.text, ...choice }, mode);
		return c.json({ chat: await chats.state(made) }, 200);
	});

	v1.openapi(openTerminal, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
		// It runs on the owner's agent account: only they open it (others watch it once it runs).
		if (row.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can open its agent in a terminal.");
		if (row.blockId || isSheetChat(row)) throw new RequestError(409, "terminal_unsupported", "A block's or an investigation's chat has no terminal session.");
		requireLive(scope, (id) => links.isOnline(id));
		const body = c.req.valid("json");
		const { ctr } = await modeOf(row);
		if (ctr?.unstarted) throw new RequestError(409, "container_unstarted", "Start the project first: its first message sets it up.");
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		return c.json(await chats.openTerminal(row, scope.auth.user, { provider: body.provider, model: body.model, effort: body.effort }, { cols: body.cols ?? 120, rows: body.rows ?? 32 }), 200);
	});

	v1.openapi(endTerminal, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		if (row.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_chat", "This is someone else's chat. Only they can end its terminal session.");
		return c.json({ ended: await chats.endTerminal(row) }, 200);
	});

	v1.openapi(unqueue, async (c) => {
		const { id, item } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit");
		await chats.unqueue(row, item, scope.auth.user.id, scope.role === "owner");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(editQueued, async (c) => {
		const { id, item } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit");
		return c.json(await chats.editQueued(row, item, scope.auth.user.id, scope.role === "owner", c.req.valid("json").text), 200);
	});

	v1.openapi(steer, async (c) => {
		const { id, item } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit");
		const result = await chats.steer(row, item, scope.auth.user.id, scope.role === "owner");
		return c.json({ steered: result === "steered" }, 200);
	});

	v1.openapi(clearQueue, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const removed = await chats.clearQueue(row, scope.auth.user.id, scope.role === "owner");
		return c.json({ removed }, 200);
	});

	v1.openapi(cancel, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		// Stopping a container's spec or implementation run also moves its stage, so that path owns it. Anyone who
		// can edit may stop a run: stopping shares no agent session.
		const mode = chats.runningMode(row.id);
		if (row.containerId && mode && mode !== "chat") {
			const ctr = await containers.byId(row.containerId);
			if (ctr) await containers.stop(ctr);
			return c.json({ stopped: true }, 200);
		}
		if (chats.stop(row.id)) return c.json({ stopped: true }, 200);
		// No turn runs, but the chat still waits on work the agent left in the box (it reads as working): Stop ends that
		// work. A project's goes through the project's Stop, which also settles its stage.
		if (!chats.isRunning(row.id) && row.background.some((p) => p.state === "running")) {
			const ctr = row.containerId ? await containers.byId(row.containerId) : null;
			if (ctr) await containers.stop(ctr);
			else await chats.stopAllBackground(row, scope.auth.user.name);
			return c.json({ stopped: true }, 200);
		}
		return c.json({ stopped: false }, 200);
	});

	v1.openapi(stopSubagent, async (c) => {
		const { id, subagentId } = c.req.valid("param");
		// Like stopping the turn: anyone who can edit may, it shares no agent session.
		const { row } = await open(c, id, "edit");
		return c.json({ stopped: chats.stopSubagent(row.id, subagentId) }, 200);
	});

	v1.openapi(stopBackground, async (c) => {
		const { id, processId } = c.req.valid("param");
		// Like stopping the turn: anyone who can edit may. The process must be one this chat follows.
		const { row, scope } = await open(c, id, "edit");
		return c.json({ stopped: await chats.stopBackground(row, processId, scope.auth.user.name) }, 200);
	});

	v1.openapi(startNow, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		if (chats.queuedPosition(row.id) === null) return c.json({ started: false }, 200);
		const [host] = scope.workspace.runnerId ? await db.select({ scope: runner.scope, version: runner.version }).from(runner).where(eq(runner.id, scope.workspace.runnerId)) : [];
		// An organization's or a person's own machine is theirs to load. An official runner is shared by every organization: its limit holds.
		if (host?.scope === "official" && !isInstanceAdmin(scope.auth)) throw new RequestError(403, "forbidden", "Turns on a shared runner start in order. Only an instance admin can start one ahead of the queue.");
		if (host?.version && compareVersions(host.version, MIN_CONCURRENCY_VERSION) < 0) throw new RequestError(409, "runner_update_required", `This runner (${host.version}) is too old to start a waiting turn. Update it to ${MIN_CONCURRENCY_VERSION} or later.`);
		// Waiting for the machine's load: starting it adds to that load, so the person confirms first.
		if (chats.queuedReason(row.id) === "load" && c.req.valid("query").confirmLoad !== "true") throw new RequestError(409, "runner_overloaded", "The runner is overloaded. Starting now may slow down other workspaces.");
		return c.json({ started: chats.startNow(row.id) }, 200);
	});

	v1.openapi(retry, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		requireLive(scope, (id) => links.isOnline(id));
		requireOwner(row, scope.auth.user.id);
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		// Only whoever sent the failed message retries it (`not_your_message`): it runs on their agent account.
		return c.json(await chats.retry(row, scope.auth.user), 200);
	});

	v1.openapi(resume, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		if (scope.workspace.status === "archived") throw new RequestError(409, "workspace_archived", "This workspace is archived.");
		requireOwner(row, scope.auth.user.id);
		await limiter.hit(`chat:${scope.auth.user.id}`, LIMITS.chatSend);
		// The continuation runs on the account the cut-off turn ran on: only its sender resumes it (`not_your_message`).
		return c.json({ queue: await chats.resumeInterrupted(row, scope.auth.user.id) }, 200);
	});

	v1.openapi(usage, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "view");
		return c.json(await chats.usage(row, scope.auth.user.id), 200);
	});

	v1.openapi(resumeUsage, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		// Held messages run on their sender's account: theirs to resume.
		const held = await chats.heldKey(row.id);
		if (held && held.userId !== scope.auth.user.id) throw new RequestError(409, "not_your_message", "Only the person whose agent account it is can resume it.");
		return c.json({ chats: held ? await chats.resumeUsage(held.key, "person") : 0 }, 200);
	});
}
