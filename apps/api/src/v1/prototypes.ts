/**
 * A prototype's review (A47). Its comments are object comments on the `.yproto` object: a moment of a round (`time`)
 * or a pin on a screen (`frame`, with `x`/`y`, `at` and `round`). From them:
 *
 * - Refine: an item an agent works on, writing the next round into the bundle from the open comments.
 * - Implement: an item an agent works on, building a round in the project's code.
 * - Pins → items: one item per chosen thread, started from the prototype (`object_link` `started_from`), with a reply
 *   on the thread naming it. A thread turned into an item once answers that item again.
 *
 * All of them need edit access to the prototype's project; another project's prototype is not found. The screenshot
 * capture the prototypes mod used stays in `screens.ts`.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { type CommentAnchor, PrototypeAgentBody, PrototypeAgentResult, PrototypePinsToItemsBody, PrototypePinsToItemsResult } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, asc, eq, inArray, isNull, like } from "drizzle-orm";
import type { App } from "../app.ts";
import { comment, commentThread, item, object, objectLink } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { agentItem, titleOf } from "../lib/agent-items.ts";
import { addComment, announceThread } from "../lib/comments.ts";
import { projectKeys } from "../lib/items/query.ts";
import { assigneeOfNew, createItem } from "../lib/items/write.ts";
import { ensureObject } from "../lib/objects.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["prototypes"];
const idParam = z.object({ id: z.string() });

const refine = createRoute({ method: "post", path: "/objects/{id}/prototype/refine", tags, summary: "Ask an agent for the prototype's next round, from its open comments", request: { params: idParam, body: jsonBody(PrototypeAgentBody) }, responses: { 200: jsonRes(PrototypeAgentResult), ...errorResponses } });
const implement = createRoute({ method: "post", path: "/objects/{id}/prototype/implement", tags, summary: "Ask an agent to build a round of the prototype in the project's code", request: { params: idParam, body: jsonBody(PrototypeAgentBody) }, responses: { 200: jsonRes(PrototypeAgentResult), ...errorResponses } });
const pinsToItems = createRoute({ method: "post", path: "/objects/{id}/prototype/items", tags, summary: "Make an item of each chosen pin or timecoded comment of the prototype", request: { params: idParam, body: jsonBody(PrototypePinsToItemsBody) }, responses: { 200: jsonRes(PrototypePinsToItemsResult), ...errorResponses } });

/** `m:ss` of seconds. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Where a prototype comment is, in words: "screen `s1` in round 2", "pin on screen `s1` (40%, 25%) in round 3",
 * "area on screen `s1` (40%, 25% to 60%, 50%) in round 3"; an older one's moment too ("0:12 in round 2").
 */
export function placeOf(anchor: CommentAnchor): string {
	const round = "round" in anchor && anchor.round ? ` in round ${anchor.round}` : "";
	if (anchor.kind === "time") return `${clock(anchor.at)}${anchor.end !== undefined ? `–${clock(anchor.end)}` : ""}${round}`;
	if (anchor.kind === "frame") {
		const { x, y, w, h } = anchor;
		const at = (px: number, py: number) => `${Math.round(px * 100)}%, ${Math.round(py * 100)}%`;
		const moment = `${anchor.at !== undefined ? ` at ${clock(anchor.at)}` : ""}${round}`;
		if (x === undefined || y === undefined) return `screen \`${anchor.frameId}\`${moment}`;
		if (w && h) return `area on screen \`${anchor.frameId}\` (${at(x, y)} to ${at(x + w, y + h)})${moment}`;
		return `pin on screen \`${anchor.frameId}\` (${at(x, y)})${moment}`;
	}
	return "the prototype";
}

/** The round a comment is of, when it says. */
const roundOf = (anchor: CommentAnchor): number | null => ("round" in anchor && typeof anchor.round === "number" ? anchor.round : null);

export interface ProtoNote {
	place: string;
	body: string;
}

/** The instructions for the next round, from the comments still open. */
export function refineInstructions(proto: { title: string; path: string }, round: number, notes: ProtoNote[], prompt?: string): string {
	return [
		`Refine the prototype "${proto.title}" (\`${proto.path}\`): add its next round, starting from round ${round}.`,
		"",
		`Edit \`${proto.path}/prototype.json\` (yard/proto@2): append a round numbered one above the highest there (round ${round} may not be the last), keep every round it has as it is, and put the new screens' files in the bundle.`,
		"Fill the round's `changes`: what changed and why (naming the screens), and what was kept as it was.",
		...(prompt?.trim() ? ["", prompt.trim()] : []),
		"",
		notes.length ? "The open comments on it:" : "There are no open comments: improve what the prompt asks.",
		...notes.map((n) => `- ${n.place}: ${n.body.replace(/\s+/g, " ").trim()}`),
		"",
		"Resolve each comment you dealt with, saying in a reply what you changed.",
	].join("\n");
}

/** The instructions for building a round in the project's code. */
export function implementInstructions(proto: { title: string; path: string }, round: number, notes: ProtoNote[], prompt?: string): string {
	return [
		`Build round ${round} of the prototype "${proto.title}" (\`${proto.path}\`) in this project's code.`,
		"",
		`Its screens and timeline are in \`${proto.path}/prototype.json\` (yard/proto@2); match the screens of round ${round}, using the project's own components and styles.`,
		...(prompt?.trim() ? ["", prompt.trim()] : []),
		...(notes.length ? ["", "Comments still open on it, to keep in mind:", ...notes.map((n) => `- ${n.place}: ${n.body.replace(/\s+/g, " ").trim()}`)] : []),
		"",
		"Do not change the prototype bundle. Say in your last message which files you changed and what is left.",
	].join("\n");
}

/** The marker an item made from a thread carries in its body, so the thread answers that item again. */
const fromThread = (threadId: string) => `<!-- yard:from-thread ${threadId} -->`;

export function registerPrototypeRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The prototype object (a `.yproto` of a project the caller can edit); anything else answers 404. */
	async function prototypeFor(c: Parameters<typeof requireAuth>[0], id: string) {
		requireAuth(c);
		const [row] = await db.select().from(object).where(eq(object.id, id));
		if (!row || row.deletedAt || row.kind !== "prototype" || !row.projectId || !row.path) throw notFound("prototype_not_found");
		const scope = await requireWorkspace(c, row.projectId, "edit");
		return { row: row as typeof row & { projectId: string; path: string }, scope };
	}

	/** The prototype's open threads, of `round` when given (a thread that names no round counts for every round), oldest first. */
	async function openNotes(objectId: string, round: number | null) {
		const threads = await db.select().from(commentThread).where(and(eq(commentThread.objectId, objectId), isNull(commentThread.resolvedAt))).orderBy(asc(commentThread.createdAt)).limit(200);
		const mine = threads.filter((t) => round === null || roundOf(t.anchor as CommentAnchor) === null || roundOf(t.anchor as CommentAnchor) === round);
		const firsts = mine.length ? await db.select({ threadId: comment.threadId, body: comment.body, deletedAt: comment.deletedAt }).from(comment).where(inArray(comment.threadId, mine.map((t) => t.id))).orderBy(asc(comment.createdAt)) : [];
		const bodyOf = new Map<string, string>();
		for (const f of firsts) if (!f.deletedAt && !bodyOf.has(f.threadId)) bodyOf.set(f.threadId, f.body);
		const latest = Math.max(0, ...threads.map((t) => roundOf(t.anchor as CommentAnchor) ?? 0));
		return { latest, notes: mine.filter((t) => bodyOf.has(t.id)).map((t) => ({ place: placeOf(t.anchor as CommentAnchor), body: bodyOf.get(t.id)! })) };
	}

	const agentRoute = (kind: "refine" | "implement") => async (c: Parameters<typeof requireAuth>[0], id: string, body: PrototypeAgentBody) => {
		const { row, scope } = await prototypeFor(c, id);
		const { latest, notes } = await openNotes(row.id, body.round ?? null);
		const round = body.round ?? Math.max(1, latest);
		const proto = { title: row.title ?? row.path.slice(row.path.lastIndexOf("/") + 1).replace(/\.yproto$/, ""), path: row.path };
		const result = await agentItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, scope.auth.user, {
			title: kind === "refine" ? `Refine ${proto.title} (from round ${round})` : `Implement ${proto.title} (round ${round})`,
			body: kind === "refine" ? refineInstructions(proto, round, notes, body.prompt) : implementInstructions(proto, round, notes, body.prompt),
			...(kind === "refine" ? { makes: "prototype" as const } : {}),
			start: { agentAccountId: body.agentAccountId ?? null, planFirst: false, mode: "work", runOn: body.runOn ?? null },
		});
		const itemObject = await ensureObject(db, { kind: "item", refId: result.itemId, orgId: scope.org.id, projectId: scope.workspace.id, title: result.title });
		await db.insert(objectLink).values({ orgId: scope.org.id, fromObjectId: itemObject, toObjectId: row.id, relation: "started_from", originObjectId: itemObject, createdBy: scope.auth.user.id }).onConflictDoNothing();
		return { item: result, round, comments: notes.length };
	};
	const refineFor = agentRoute("refine");
	const implementFor = agentRoute("implement");

	v1.openapi(refine, async (c) => c.json(await refineFor(c, c.req.valid("param").id, c.req.valid("json")), 200));
	v1.openapi(implement, async (c) => c.json(await implementFor(c, c.req.valid("param").id, c.req.valid("json")), 200));

	v1.openapi(pinsToItems, async (c) => {
		const { row, scope } = await prototypeFor(c, c.req.valid("param").id);
		const ids = [...new Set(c.req.valid("json").threadIds)];
		const threads = await db.select().from(commentThread).where(and(eq(commentThread.objectId, row.id), inArray(commentThread.id, ids)));
		// A thread of another object (or none) answers like one that does not exist.
		if (threads.length !== ids.length) throw notFound("thread_not_found");
		for (const t of threads) if (!["time", "frame"].includes((t.anchor as CommentAnchor).kind)) throw new RequestError(400, "not_a_pin", "Only pins and timecoded comments become items.");
		const itemObjectOf = async (itemId: string, title: string) => ensureObject(db, { kind: "item", refId: itemId, orgId: scope.org.id, projectId: scope.workspace.id, title });
		const keys = await projectKeys(db, [scope.workspace.id]);
		const out: PrototypePinsToItemsResult["items"] = [];
		for (const id of ids) {
			const thread = threads.find((t) => t.id === id)!;
			const [made] = await db.select({ id: item.id, number: item.number, title: item.title }).from(item).where(and(eq(item.projectId, scope.workspace.id), isNull(item.deletedAt), like(item.body, `%${fromThread(id)}%`))).limit(1);
			if (made) {
				out.push({ threadId: id, itemId: made.id, key: itemKey(keys.get(scope.workspace.id) ?? null, made.number), title: made.title, existing: true });
				continue;
			}
			const [first] = await db.select({ body: comment.body }).from(comment).where(and(eq(comment.threadId, id), isNull(comment.deletedAt))).orderBy(asc(comment.createdAt)).limit(1);
			const text = first?.body ?? "";
			const place = placeOf(thread.anchor as CommentAnchor);
			const title = titleOf(text, `Prototype comment at ${place}`);
			const body = [`From a comment on the prototype \`${row.path}\` (${place}):`, "", ...text.split("\n").map((l) => `> ${l}`), "", fromThread(id)].join("\n");
			const { row: created, key } = await createItem(deps, { orgId: scope.org.id, projectId: scope.workspace.id }, { title, body, docId: null, createdBy: scope.auth.user.id, ...assigneeOfNew(scope.auth) });
			await db.insert(objectLink).values({ orgId: scope.org.id, fromObjectId: await itemObjectOf(created.id, title), toObjectId: row.id, relation: "started_from", originObjectId: row.id, createdBy: scope.auth.user.id }).onConflictDoNothing();
			await announceThread(deps, await addComment(deps, thread, { userId: scope.auth.user.id }, `Made ${key}: ${title}`));
			out.push({ threadId: id, itemId: created.id, key, title, existing: false });
		}
		return c.json({ items: out }, 200);
	});
}
