/**
 * `yard item …` in a box (wave 21): an agent reads an item's description and writes a new version of it. Any item of
 * the org the box's person may open, by its `KEY-n` (or a bare number in the box's project). A write needs edit access
 * to the item's project, and is kept as a version like one from the page (`via` "cli").
 */
import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import { itemKey } from "@yard/shared/item";
import { StartWork } from "@yard/shared/contract";
import type { BoxAutomation, BoxCliOp, BoxItem } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { item, org, project, user } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { agentItem, draftAutomationInstructions } from "../agent-items.ts";
import { createDraft } from "../automations/draft.ts";
import { attachChat, automationTarget, itemTarget } from "../chat/attach.ts";
import type { ChatRow } from "../chat/engine.ts";
import { publishProject } from "../realtime.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import { readDescription, writeDescription } from "./description.ts";
import { itemSummary } from "./query.ts";
import { resolveItem } from "./resolve.ts";
import { startWork } from "./work.ts";
import { projectKeyOf, type ItemRow } from "./write.ts";

type ItemOp = Extract<BoxCliOp, { op: `item.${string}` }>;
export const isItemOp = (request: BoxCliOp): request is ItemOp => request.op.startsWith("item.");

interface Caller {
	workspace: { id: string; orgId: string };
	role: WorkspaceRole;
	userId: string;
	kind: string;
	ref: string;
}

/** How many items and automations one agent turn (or terminal) may make. */
const MADE_PER_TURN = 20;

/** The chat of the turn that asks, and who it runs for; null from a terminal. */
async function chatOf(deps: AppDeps, caller: Caller): Promise<ChatRow | null> {
	const id = caller.kind === "turn" ? deps.chats.chatOfTurn(caller.ref) : null;
	return id ? deps.chats.byId(id) : null;
}

async function mayMake(deps: AppDeps, caller: Caller, what: string): Promise<{ me: { id: string; name: string; email: string }; done: () => Promise<void> }> {
	if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", `You can only read this project, so you cannot make ${what}.`);
	const key = `box-made:${caller.ref}`;
	await deps.limiter.check(key, { max: MADE_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
		throw new RequestError(429, "made_limit", `This ${caller.kind} has made ${MADE_PER_TURN} tasks and automations already.`);
	});
	const [me] = await deps.db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, caller.userId));
	if (!me) throw new RequestError(404, "not_found");
	return { me, done: () => deps.limiter.record(key) };
}

async function projectUrl(deps: AppDeps, projectId: string): Promise<string> {
	const [p] = await deps.db.select({ key: project.key, slug: org.slug }).from(project).innerJoin(org, eq(org.id, project.orgId)).where(eq(project.id, projectId));
	return `${deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}/${p?.slug ?? ""}/${p?.key ?? ""}`;
}

/** `yard automation create`: an empty draft, off, with the turn's chat attached; the answer says where and how to write it. */
export async function automationBoxOp(deps: AppDeps, caller: Caller, request: Extract<BoxCliOp, { op: "automation.create" }>): Promise<BoxAutomation> {
	const { done } = await mayMake(deps, caller, "an automation");
	const row = await createDraft(deps, caller.workspace.id, { title: request.title, userId: caller.userId });
	await done();
	const chat = await chatOf(deps, caller);
	if (chat) await attachChat(deps, chat, await automationTarget(deps.db, caller.workspace.id, row.objectId), { userId: caller.userId, verb: "made" });
	const title = row.spec.title ?? row.slug;
	return { id: row.objectId, title, slug: row.slug, path: row.path, instructions: draftAutomationInstructions({ title, slug: row.slug, path: row.path, empty: true }), url: `${await projectUrl(deps, caller.workspace.id)}/automations?automation=${row.objectId}` };
}

/** `yard item create`: an item of the project, with the turn's chat attached when it is a chat of the project itself. */
async function createFromBox(deps: AppDeps, caller: Caller, request: Extract<BoxCliOp, { op: "item.create" }>): Promise<{ itemId: string; notStarted?: string; attached: boolean }> {
	const { me, done } = await mayMake(deps, caller, "a task");
	const made = await agentItem(deps, { orgId: caller.workspace.orgId, projectId: caller.workspace.id }, me, { title: request.title, body: request.markdown, start: null });
	await done();
	const chat = await chatOf(deps, caller);
	// An item's own agent making another one stays the chat of its own item.
	const attached = !!chat && !chat.containerId;
	if (attached) await attachChat(deps, chat, await itemTarget(deps.db, caller.workspace.orgId, caller.workspace.id, made.itemId), { userId: caller.userId, verb: "made" });
	if (!request.start) return { itemId: made.itemId, attached };
	const [row] = await deps.db.select().from(item).where(eq(item.id, made.itemId));
	try {
		await startWork(deps, row!, me, StartWork.parse({ planFirst: false }));
		return { itemId: made.itemId, attached };
	} catch (err) {
		if (err instanceof RequestError) return { itemId: made.itemId, attached, notStarted: err.message };
		throw err;
	}
}

export async function itemBoxOp(deps: AppDeps, caller: Caller, request: ItemOp): Promise<BoxItem> {
	const { db } = deps;
	const made = request.op === "item.create" ? await createFromBox(deps, caller, request) : null;
	const ref = request.op === "item.create" ? made!.itemId : request.item;
	const missing = () => new RequestError(404, "item_not_found", `There is no item ${ref} you can open (use its key, like SHED-41).`);
	const found = await resolveItem(db, caller.workspace.orgId, ref, caller.workspace.id);
	if (!found) throw missing();
	const access = await workspaceAccess(db, caller.userId, found.projectId);
	const [row] = access ? await db.select().from(item).where(eq(item.id, found.id)) : [];
	if (!access || !row || row.deletedAt) throw missing();
	const projectKey = await projectKeyOf(db, row.projectId);
	const key = itemKey(projectKey, row.number);
	const [orgRow] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, row.orgId));
	const base = deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "");

	const answer = async (now: ItemRow, changed?: boolean): Promise<BoxItem> => {
		const d = await readDescription(db, now);
		return {
			key,
			title: now.title,
			status: itemSummary(now, projectKey).status,
			description: d?.body ?? null,
			version: d?.version ?? 0,
			updatedBy: d?.updatedBy?.name ?? null,
			updatedAt: d?.updatedAt ?? null,
			...(changed === undefined ? {} : { changed }),
			url: `${base}/${orgRow?.slug ?? ""}/${projectKey ?? "ITEM"}/items/${key}`,
		};
	};

	if (request.op === "item.show") return answer(row);
	if (request.op === "item.create") return { ...(await answer(row)), attached: made!.attached, ...(made!.notStarted ? { notStarted: made!.notStarted } : {}) };

	if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this item's project.");
	if (request.op === "item.attach") {
		const chat = await chatOf(deps, caller);
		if (!chat) throw new RequestError(409, "not_in_a_turn", "Only an agent's chat can be attached: ask for it in the chat.");
		await attachChat(deps, chat, await itemTarget(db, caller.workspace.orgId, caller.workspace.id, row.id), { userId: caller.userId });
		return { ...(await answer(row)), attached: true };
	}
	const written = await writeDescription(db, row, { body: request.markdown, base: request.base, userId: caller.userId, via: "cli" });
	if (written.changed) publishProject(deps.broker, row.projectId, "item.changed", { projectId: row.projectId, itemId: row.id, key, changed: ["body"] });
	return answer(written.row, written.changed);
}
