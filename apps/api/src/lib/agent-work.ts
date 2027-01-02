/**
 * What agents are making or changing, by kind (`GET /projects/{project}/agent-work`): an item or chat says what it
 * works on by what it does, not by its name. Two things say it:
 *
 * - the item was started for it (Draft with AI, Make a prototype): `makes` in its `agent_pref`, and a `started_from`
 *   link when it changes one that is there;
 * - in the turn that runs, the agent wrote a file of one (`.yard/automations/<slug>.flow/…`): kept in memory while the
 *   turn runs, so an ordinary item, a chat or an attached session shows up too. After the turn the object itself
 *   carries the item (`made_by`).
 *
 * Nothing is listed of an item that is done, nor of one whose agent stopped with the thing made: that is then in the
 * app's own list.
 */
import type { AgentWorkKind, AgentWorkRow, AgentWorkState, ChatActivity } from "@yard/shared/contract";
import { itemKey } from "@yard/shared/item";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { chat, container, item, itemQueue, object, objectLink } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { projectKeys } from "./items/query.ts";
import { linkMadeBy } from "./made-by.ts";

/** What an item was started to make, as its row keeps it (`item.agent_pref`): never in its text. */
export const makesPref = (kind: AgentWorkKind) => ({ v: 1, makes: kind });

const KINDS: readonly { kind: AgentWorkKind; path: RegExp }[] = [
	{ kind: "automation", path: /\.yard[\\/]+automations[\\/]+([A-Za-z0-9][A-Za-z0-9._-]{0,99})\.flow\b/ },
	{ kind: "prototype", path: /\.yard[\\/]+prototypes[\\/]+([A-Za-z0-9][A-Za-z0-9._-]{0,99})\.yproto\b/ },
	{ kind: "doc", path: /\.yard[\\/]+docs[\\/]+([A-Za-z0-9][A-Za-z0-9._-]{0,99})\.ydoc\b/ },
];
/** A command that writes: reading a flow is not working on it. */
const WRITES = /(^|[^0-9&>])>{1,2}\s*[^&\s]|\b(tee|cp|mv|mkdir|touch|install|apply_patch)\b|\bsed\s+-i|\bopen\(/;
const DIRS: Record<AgentWorkKind, { dir: string; suffix: string }> = {
	automation: { dir: ".yard/automations", suffix: ".flow" },
	prototype: { dir: ".yard/prototypes", suffix: ".yproto" },
	doc: { dir: ".yard/docs", suffix: ".ydoc" },
};

/** The thing a step of a turn writes, if it is one of these kinds. */
export function writtenBy(step: Pick<ChatActivity, "kind" | "label" | "detail" | "input">): { kind: AgentWorkKind; slug: string } | null {
	if (step.kind !== "edit" && step.kind !== "run") return null;
	const text = [step.label, step.detail, step.input].filter(Boolean).join("\n");
	if (step.kind === "run" && !WRITES.test(text)) return null;
	for (const k of KINDS) {
		const m = k.path.exec(text);
		if (m) return { kind: k.kind, slug: m[1]! };
	}
	return null;
}

interface Seen {
	workspaceId: string;
	containerId: string | null;
	kind: AgentWorkKind;
	slug: string;
}
/** By chat: what the turn that runs in it wrote, the newest of each kind. */
const seen = new Map<string, Map<AgentWorkKind, Seen>>();

/** Follows the turns: what they write, until they end. Browsers on the project are told, so the app's row comes at once. */
export function startAgentWorkWatch(deps: Pick<AppDeps, "chats" | "broker">): void {
	const tell = (s: Seen) => deps.broker.publish(`ws:${s.workspaceId}`, "fs.changed", { workspaceId: s.workspaceId, container: null, paths: [`${DIRS[s.kind].dir}/${s.slug}${DIRS[s.kind].suffix}`] });
	deps.chats.activityChanged.push((row, step) => {
		const wrote = writtenBy(step);
		if (!wrote) return;
		const mine = seen.get(row.id) ?? new Map<AgentWorkKind, Seen>();
		if (mine.get(wrote.kind)?.slug === wrote.slug) return;
		const now: Seen = { workspaceId: row.workspaceId, containerId: row.containerId, ...wrote };
		mine.set(wrote.kind, now);
		seen.set(row.id, mine);
		tell(now);
	});
	deps.chats.turnEnded.push(async (end) => {
		const mine = seen.get(end.chat.id);
		if (!mine) return;
		seen.delete(end.chat.id);
		for (const s of mine.values()) tell(s);
	});
}

/** The item whose folder (`container.slug`) something was written in: who it is for, and a `made_by` link to it. */
export async function madeInItem(db: Db, projectId: string, slug: string): Promise<{ userId: string | null; link(objectId: string): Promise<void> } | null> {
	const [row] = await db
		.select({ id: item.id, orgId: item.orgId, projectId: item.projectId, title: item.title, number: item.number, createdBy: item.createdBy, startedBy: item.startedBy })
		.from(container)
		.innerJoin(item, eq(item.containerId, container.id))
		.where(and(eq(container.workspaceId, projectId), eq(container.slug, slug)))
		.orderBy(desc(container.createdAt))
		.limit(1);
	if (!row) return null;
	const userId = row.startedBy ?? row.createdBy;
	return { userId, link: (objectId) => linkMadeBy(db, { orgId: row.orgId, objectId, made: { id: row.id, orgId: row.orgId, projectId: row.projectId, title: row.title, key: "" }, userId }) };
}

/** The item each object was made in: its id, key and title (the newest link). */
export async function makersOf(db: Db, projectId: string, objectIds: readonly string[]): Promise<Map<string, { id: string; key: string; title: string }>> {
	const out = new Map<string, { id: string; key: string; title: string }>();
	if (!objectIds.length) return out;
	const rows = await db
		.select({ from: objectLink.fromObjectId, id: item.id, number: item.number, title: item.title, projectId: item.projectId })
		.from(objectLink)
		.innerJoin(object, eq(object.id, objectLink.toObjectId))
		.innerJoin(item, eq(item.id, object.refId))
		// An item moved to another project is that project's to show.
		.where(and(inArray(objectLink.fromObjectId, [...objectIds]), eq(objectLink.relation, "made_by"), eq(object.kind, "item"), eq(item.projectId, projectId), isNull(item.deletedAt)))
		.orderBy(desc(objectLink.createdAt));
	const keys = await projectKeys(db, [projectId]);
	for (const r of rows) if (!out.has(r.from)) out.set(r.from, { id: r.id, key: itemKey(keys.get(r.projectId) ?? null, r.number), title: r.title });
	return out;
}

const WORKING = new Set(["running", "background", "terminal"]);
function stateOf(agentState: string | null, opts: { creating?: boolean; queued?: boolean; started?: boolean }): AgentWorkState {
	if (opts.creating || (agentState && WORKING.has(agentState))) return "working";
	if (agentState === "awaiting_input") return "your_turn";
	if (agentState === "error") return "error";
	if (opts.queued) return "queued";
	return opts.started ? "your_turn" : "not_started";
}

interface Target {
	id: string | null;
	title: string;
	/** It was there before this item: the item changes it. */
	before: boolean;
}

/** A project's live work on things of a kind (or of every kind), newest first. Someone else's chat is shown without its name or link. */
export async function agentWorkOf(db: Db, projectId: string, viewerId: string, kind?: AgentWorkKind): Promise<AgentWorkRow[]> {
	const kinds = kind ? [kind] : KINDS.map((k) => k.kind);
	const live = [...seen.entries()].flatMap(([chatId, m]) => [...m.values()].filter((s) => s.workspaceId === projectId && kinds.includes(s.kind)).map((s) => ({ chatId, ...s })));
	const containers = [...new Set(live.flatMap((s) => (s.containerId ? [s.containerId] : [])))];
	const items = await db
		.select({ id: item.id, number: item.number, title: item.title, pref: item.agentPref, createdAt: item.createdAt, containerId: item.containerId, status: container.status, agentState: container.agentState })
		.from(item)
		.leftJoin(container, eq(container.id, item.containerId))
		.where(and(eq(item.projectId, projectId), isNull(item.deletedAt), isNull(item.statusOverride), or(inArray(sql`${item.agentPref} ->> 'makes'`, kinds), ...(containers.length ? [inArray(item.containerId, containers)] : []))))
		.orderBy(desc(item.createdAt))
		.limit(100);
	// A task's box is done once its agent reported; asked for more there, it is at work again.
	const open = items.filter((i) => i.status !== "done" || (i.agentState && WORKING.has(i.agentState)) || live.some((s) => s.containerId === i.containerId));
	const ids = open.map((i) => i.id);
	const queued = new Set(ids.length ? (await db.select({ id: itemQueue.itemId }).from(itemQueue).where(and(inArray(itemQueue.itemId, ids), eq(itemQueue.state, "pending")))).map((q) => q.id) : []);
	const objects = live.length || ids.length ? await db.select({ id: object.id, kind: object.kind, title: object.title, path: object.path, deletedAt: object.deletedAt, createdAt: object.createdAt }).from(object).where(and(eq(object.projectId, projectId), inArray(object.kind, kinds))) : [];
	const there = new Map(objects.filter((o) => !o.deletedAt).map((o) => [o.id, o]));
	const links = ids.length
		? await db
				.select({ from: objectLink.fromObjectId, to: objectLink.toObjectId, relation: objectLink.relation, itemId: object.refId, itemObject: object.id })
				.from(objectLink)
				.innerJoin(object, and(or(eq(object.id, objectLink.fromObjectId), eq(object.id, objectLink.toObjectId)), eq(object.kind, "item"), inArray(object.refId, ids)))
				.where(inArray(objectLink.relation, ["made_by", "started_from"]))
		: [];

	/** What the work is on: the file its turn writes now, else what it was started from, else what it made. */
	const targetOf = (k: AgentWorkKind, itemId: string | null, wrote: { slug: string } | undefined, since: Date | null): Target | null => {
		if (wrote) {
			const path = `${DIRS[k].dir}/${wrote.slug}${DIRS[k].suffix}`;
			const o = [...there.values()].find((x) => x.kind === k && x.path === path);
			const own = !!o && links.some((l) => l.itemId === itemId && l.relation === "made_by" && l.from === o.id);
			return { id: o?.id ?? null, title: o?.title ?? wrote.slug, before: !!o && !own && (!since || o.createdAt < since) };
		}
		for (const relation of ["started_from", "made_by"] as const) {
			for (const l of links) {
				if (l.itemId !== itemId || l.relation !== relation) continue;
				const o = there.get(l.from === l.itemObject ? l.to : l.from);
				if (o?.kind === k) return { id: o.id, title: o.title ?? "Untitled", before: relation === "started_from" };
			}
		}
		return null;
	};

	const keys = await projectKeys(db, [projectId]);
	const out: AgentWorkRow[] = [];
	for (const i of open) {
		for (const k of kinds) {
			const wrote = live.find((s) => s.kind === k && s.containerId === i.containerId);
			if (!wrote && i.pref?.makes !== k) continue;
			const state = stateOf(i.agentState, { creating: i.status === "creating", queued: queued.has(i.id), started: !!i.containerId });
			const target = targetOf(k, i.id, wrote, i.createdAt);
			// It stopped with the thing there: the app's own list has it.
			if (state === "your_turn" && i.agentState === "idle" && target) continue;
			out.push({ id: `${i.id}:${k}`, kind: k, itemId: i.id, key: itemKey(keys.get(projectId) ?? null, i.number), chatId: null, title: i.title, verb: target?.before ? "changing" : "making", target: target && { id: target.id, title: target.title }, state });
		}
	}
	const alone = live.filter((s) => !s.containerId);
	const chats = alone.length ? await db.select({ id: chat.id, title: chat.blockTitle, userId: chat.userId, status: chat.status }).from(chat).where(inArray(chat.id, alone.map((s) => s.chatId))) : [];
	for (const s of alone) {
		const c = chats.find((x) => x.id === s.chatId);
		if (!c) continue;
		const mine = c.userId === viewerId;
		const target = targetOf(s.kind, null, s, null);
		out.push({ id: `${c.id}:${s.kind}`, kind: s.kind, itemId: null, key: null, chatId: mine ? c.id : null, title: (mine && c.title) || "A chat", verb: target?.before ? "changing" : "making", target: target && { id: target.id, title: target.title }, state: stateOf(c.status, { started: true }) });
	}
	return out;
}
