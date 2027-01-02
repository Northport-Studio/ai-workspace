/**
 * What a chat is attached to: the items and automations it works on (an `attached` link from the chat's object to
 * theirs in `object_link`). Every conversation with an agent is one chat; attached, it is that thing's chat too, so the
 * item's Chat tab, the automation's page and Runs show the same one. `chat.item_id` names the item it was last attached
 * to, so its turns count as that item's runs and move its status.
 */
import { notFound, RequestError } from "@yard/shared";
import type { AgentChatRow, ChatAttachment } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, asc, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { automation, chat, chatMessage, chatQueue, container, item, object, objectLink, project, research, type ResearchRow, user } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { automationById } from "../automations/index.ts";
import { projectKeys } from "../items/query.ts";
import { resolveItem } from "../items/resolve.ts";
import { refreshItemStatus } from "../items/status.ts";
import { ensureObject } from "../objects.ts";
import { publishProject } from "../realtime.ts";
import { chatNames } from "../runs/query.ts";
import type { ChatRow } from "./engine.ts";

type Deps = Pick<AppDeps, "db" | "broker" | "chats">;

/** What a chat can be attached to, found and checked: the object its link points at, and what its card shows. */
export interface AttachTarget extends ChatAttachment {
	projectId: string;
}

const WORKING = new Set(["running", "background", "terminal"]);

/** An item of the chat's own project (its agent works there); any other is not found. */
export async function itemTarget(db: Db, orgId: string, projectId: string, ref: string): Promise<AttachTarget> {
	const found = await resolveItem(db, orgId, ref, projectId);
	const [row] = found?.projectId === projectId ? await db.select().from(item).where(eq(item.id, found.id)) : [];
	if (!row || row.deletedAt) throw notFound("item_not_found");
	const keys = await projectKeys(db, [projectId]);
	const objectId = await ensureObject(db, { kind: "item", refId: row.id, orgId, projectId, title: row.title });
	return { kind: "item", objectId, id: row.id, key: itemKey(keys.get(projectId) ?? null, row.number), title: row.title, state: row.derivedStatus, projectId };
}

const automationState = (row: { draft: boolean; enabled: boolean }): string => (row.draft ? "draft" : row.enabled ? "on" : "off");

/** An automation of the chat's own project, by its id or its folder's name. */
export async function automationTarget(db: Db, projectId: string, ref: string): Promise<AttachTarget> {
	const row = (await automationById(db, ref)) ?? (await db.select().from(automation).where(and(eq(automation.projectId, projectId), eq(automation.slug, ref))))[0];
	const [o] = row?.projectId === projectId ? await db.select({ deletedAt: object.deletedAt }).from(object).where(eq(object.id, row.objectId)) : [];
	if (!row || !o || o.deletedAt) throw notFound("automation_not_found");
	return { kind: "automation", objectId: row.objectId, id: row.objectId, key: null, title: row.spec.title ?? row.slug, state: automationState(row), projectId };
}

type ResearchRef = Pick<ResearchRow, "docId" | "title" | "category">;
const researchAttachment = (row: ResearchRef, objectId: string): ChatAttachment => ({ kind: "research", objectId, id: row.docId, key: null, title: row.title, state: row.category });

/** Research an agent of the project filed or brought up to date; the caller has checked that the project may see it. */
export const researchTarget = (row: ResearchRef, objectId: string, projectId: string): AttachTarget => ({ ...researchAttachment(row, objectId), projectId });

const chatObject = (db: Db, row: Pick<ChatRow, "id" | "workspaceId">, orgId: string) => ensureObject(db, { kind: "chat", refId: row.id, orgId, projectId: row.workspaceId });

async function orgOf(db: Db, projectId: string): Promise<string> {
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) throw notFound("workspace_not_found");
	return p.orgId;
}

/** Attaches a chat to `target` and says so in it, as a card. Asked again, it stays attached and says nothing. */
export async function attachChat(deps: Deps, row: ChatRow, target: AttachTarget, by: { userId: string; verb?: "made" | "attached"; quiet?: boolean }): Promise<ChatAttachment> {
	const { db } = deps;
	if (row.closedAt) throw new RequestError(409, "chat_closed", "This chat was closed. Write in another one.");
	if (row.workspaceId !== target.projectId) throw new RequestError(409, "other_project", "A chat works in one project; that is in another.");
	const from = await chatObject(db, row, await orgOf(db, row.workspaceId));
	const made = await db
		.insert(objectLink)
		.values({ orgId: await orgOf(db, row.workspaceId), fromObjectId: from, toObjectId: target.objectId, relation: "attached", originObjectId: from, createdBy: by.userId })
		.onConflictDoNothing()
		.returning({ id: objectLink.id });
	const { projectId: _project, ...attachment } = target;
	if (target.kind === "item" && !row.containerId) {
		await db.update(chat).set({ itemId: target.id }).where(eq(chat.id, row.id));
		await refreshItemStatus(deps, target.id);
	}
	if (!made.length) return attachment;
	if (!by.quiet) await deps.chats.post(row, { role: "system", text: `${by.verb === "made" ? "Made" : "Attached to"} ${target.key ? `${target.key} ` : ""}${target.title}`, meta: { attached: { verb: by.verb ?? "attached", ...attachment } } });
	tell(deps, row, target);
	return attachment;
}

/** Takes a chat off something; the chat and the thing both stay. */
export async function detachChat(deps: Deps, row: ChatRow, objectId: string): Promise<void> {
	const { db } = deps;
	const from = await chatObject(db, row, await orgOf(db, row.workspaceId));
	const gone = await db.delete(objectLink).where(and(eq(objectLink.fromObjectId, from), eq(objectLink.toObjectId, objectId), eq(objectLink.relation, "attached"))).returning({ id: objectLink.id });
	if (!gone.length) return;
	const [o] = await db.select({ kind: object.kind, refId: object.refId }).from(object).where(eq(object.id, objectId));
	if (o?.kind === "item" && row.itemId === o.refId && !row.containerId) {
		await db.update(chat).set({ itemId: null }).where(eq(chat.id, row.id));
		await refreshItemStatus(deps, o.refId);
	}
	if (o) tell(deps, row, { kind: o.kind as ChatAttachment["kind"], id: o.refId });
}

/** Open pages of the chat, and of the thing, read what is attached again. */
function tell(deps: Deps, row: ChatRow, target: { kind: ChatAttachment["kind"]; id: string; key?: string | null }): void {
	deps.chats.announce(row);
	if (target.kind === "item") publishProject(deps.broker, row.workspaceId, "item.changed", { projectId: row.workspaceId, itemId: target.id, key: target.key ?? "", changed: ["chats"] });
}

/** What each chat is attached to, in the order it was; things that are gone are left out. */
export async function attachmentsOf(db: Db, chatIds: readonly string[]): Promise<Map<string, ChatAttachment[]>> {
	const out = new Map<string, ChatAttachment[]>();
	if (!chatIds.length) return out;
	const links = await db
		.select({ chatId: object.refId, to: objectLink.toObjectId })
		.from(objectLink)
		.innerJoin(object, and(eq(object.id, objectLink.fromObjectId), eq(object.kind, "chat")))
		.where(and(inArray(object.refId, [...chatIds]), eq(objectLink.relation, "attached")))
		.orderBy(asc(objectLink.createdAt));
	const ids = [...new Set(links.map((l) => l.to))];
	if (!ids.length) return out;
	const items = await db
		.select({ objectId: object.id, id: item.id, number: item.number, title: item.title, status: item.derivedStatus, projectId: item.projectId })
		.from(object)
		.innerJoin(item, eq(item.id, object.refId))
		.where(and(inArray(object.id, ids), eq(object.kind, "item"), isNull(item.deletedAt)));
	const automations = await db
		.select({ objectId: automation.objectId, spec: automation.spec, slug: automation.slug, draft: automation.draft, enabled: automation.enabled })
		.from(automation)
		.innerJoin(object, eq(object.id, automation.objectId))
		.where(and(inArray(automation.objectId, ids), isNull(object.deletedAt)));
	const researched = await db.select({ objectId: research.objectId, docId: research.docId, title: research.title, category: research.category }).from(research).innerJoin(object, eq(object.id, research.objectId)).where(and(inArray(research.objectId, ids), isNull(object.deletedAt)));
	const keys = await projectKeys(db, items.map((i) => i.projectId));
	const by = new Map<string, ChatAttachment>([
		...items.map((i): [string, ChatAttachment] => [i.objectId, { kind: "item", objectId: i.objectId, id: i.id, key: itemKey(keys.get(i.projectId) ?? null, i.number), title: i.title, state: i.status }]),
		...automations.map((a): [string, ChatAttachment] => [a.objectId, { kind: "automation", objectId: a.objectId, id: a.objectId, key: null, title: a.spec.title ?? a.slug, state: automationState(a) }]),
		...researched.map((r): [string, ChatAttachment] => [r.objectId!, researchAttachment(r, r.objectId!)]),
	]);
	for (const l of links) {
		const a = by.get(l.to);
		if (a) out.set(l.chatId, [...(out.get(l.chatId) ?? []), a]);
	}
	return out;
}

export interface AgentChatFilter {
	projectIds: string[];
	viewerId: string;
	/** The chats of this item, or of this automation (its object id). */
	itemId?: string;
	objectId?: string;
	active?: boolean;
	limit: number;
}

/**
 * Agent chats, the newest activity first. Someone else's chat is listed once it is work others see: in an item's box,
 * or attached to something. Their chats with their own agent (Ask) are theirs. Chats nobody wrote in are left out.
 */
export async function agentChats(deps: Pick<AppDeps, "db" | "chats">, filter: AgentChatFilter): Promise<AgentChatRow[]> {
	const { db } = deps;
	if (!filter.projectIds.length) return [];
	const attachedTo = async (where: ReturnType<typeof and>) =>
		(await db.select({ id: from.refId }).from(objectLink).innerJoin(from, and(eq(from.id, objectLink.fromObjectId), eq(from.kind, "chat"))).where(and(eq(objectLink.relation, "attached"), where))).map((r) => r.id);
	const from = object;
	let only: ReturnType<typeof and>;
	if (filter.itemId) {
		const [it] = await db.select({ containerId: item.containerId, objectId: object.id }).from(item).leftJoin(object, and(eq(object.kind, "item"), eq(object.refId, item.id))).where(eq(item.id, filter.itemId));
		const ids = it?.objectId ? await attachedTo(eq(objectLink.toObjectId, it.objectId)) : [];
		only = or(eq(chat.itemId, filter.itemId), ...(ids.length ? [inArray(chat.id, ids)] : []), ...(it?.containerId ? [eq(chat.containerId, it.containerId)] : []));
	} else if (filter.objectId) {
		const ids = await attachedTo(eq(objectLink.toObjectId, filter.objectId));
		if (!ids.length) return [];
		only = inArray(chat.id, ids);
	}
	// More than asked for: what the viewer may not see is taken out after.
	const rows = await db
		.select()
		.from(chat)
		.where(and(inArray(chat.workspaceId, filter.projectIds), eq(chat.kind, "main"), isNull(chat.closedAt), isNull(chat.blockId), isNull(chat.conversationId), gt(chat.nextSeq, filter.itemId || filter.objectId ? 0 : 1), ...(filter.active ? [inArray(chat.status, ["running", "background", "terminal", "awaiting_input"])] : []), only))
		.orderBy(desc(chat.createdAt))
		.limit(Math.max(400, filter.limit * 4));
	const attached = await attachmentsOf(db, rows.map((r) => r.id));
	const shown = rows.filter((r) => r.userId === filter.viewerId || !!r.containerId || !!r.itemId || attached.has(r.id));
	if (!shown.length) return [];
	const ids = shown.map((r) => r.id);
	const last = new Map((await db.selectDistinctOn([chatMessage.chatId], { chatId: chatMessage.chatId, at: chatMessage.createdAt }).from(chatMessage).where(inArray(chatMessage.chatId, ids)).orderBy(chatMessage.chatId, desc(chatMessage.seq))).map((m) => [m.chatId, m.at]));
	const at = (r: ChatRow) => last.get(r.id) ?? r.createdAt;
	const waiting = new Set((await db.selectDistinct({ id: chatQueue.chatId }).from(chatQueue).where(inArray(chatQueue.chatId, ids))).map((q) => q.id));
	const live = (r: ChatRow) => WORKING.has(r.status) || waiting.has(r.id);
	const page = shown.sort((a, b) => Number(live(b)) - Number(live(a)) || at(b).getTime() - at(a).getTime()).slice(0, filter.limit);
	const pageIds = page.map((r) => r.id);
	const [names, answered, owners, boxes] = await Promise.all([
		chatNames(db, pageIds),
		db.selectDistinctOn([chatMessage.chatId], { chatId: chatMessage.chatId, meta: chatMessage.meta }).from(chatMessage).where(and(inArray(chatMessage.chatId, pageIds), eq(chatMessage.role, "agent"))).orderBy(chatMessage.chatId, desc(chatMessage.seq)),
		db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, page.flatMap((r) => (r.userId ? [r.userId] : [])))),
		db.select({ containerId: container.id, id: item.id, number: item.number, title: item.title, projectId: item.projectId }).from(container).innerJoin(item, eq(item.containerId, container.id)).where(inArray(container.id, page.flatMap((r) => (r.containerId ? [r.containerId] : [])))),
	]);
	const keys = await projectKeys(db, boxes.map((b) => b.projectId));
	const agentOf = new Map(answered.map((m) => [m.chatId, m.meta.agent ?? null]));
	const nameOf = new Map(owners.map((o) => [o.id, o.name]));
	return page.map((r) => {
		const box = boxes.find((b) => b.containerId === r.containerId);
		const running = deps.chats.runningAgent(r.id);
		const agent = running ?? agentOf.get(r.id) ?? null;
		return {
			id: r.id,
			projectId: r.workspaceId,
			title: box?.title ?? names.get(r.id) ?? attached.get(r.id)?.[0]?.title ?? "New chat",
			owner: r.userId ? { id: r.userId, name: nameOf.get(r.userId) ?? "Someone" } : null,
			mine: r.userId === filter.viewerId,
			status: r.status,
			working: live(r),
			step: running?.step ?? null,
			provider: agent?.provider ?? null,
			model: agent?.model ?? null,
			item: box ? { id: box.id, key: itemKey(keys.get(box.projectId) ?? null, box.number), title: box.title } : null,
			attached: attached.get(r.id) ?? [],
			messages: r.nextSeq - 1,
			lastActivityAt: at(r).toISOString(),
		};
	});
}
