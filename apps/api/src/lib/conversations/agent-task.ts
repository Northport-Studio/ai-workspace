/**
 * `@agent` turns a message into a task (plan W, W35). A top-level message in a channel that mentions an agent makes
 * an item in the channel's project (or uses the item it links with `#KEY-n` or a task reference), attaches the
 * message's files and references to it, starts work on the sender's own agent account (Start work, W4: it queues when
 * the account or agent is busy) and answers in the message's thread with the item. A thread reply, a DM or a
 * project chat is a question instead ("Ask agent about this": `ConversationAgents.ask`). Someone who cannot edit the
 * project (a viewer, a client guest) cannot hand work to an agent.
 */
import { AGENT_HANDLES, canEditWorkspace, RequestError } from "@yard/shared";
import { StartWork, type WorkResult } from "@yard/shared/contract";
import { referencesOfMarkdown } from "@yard/shared/entity";
import { itemKey } from "@yard/shared/item";
import { and, eq } from "drizzle-orm";
import { conversationMessage, item, project } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { resolveItem } from "../items/index.ts";
import { startWork } from "../items/work.ts";
import { createItem, type ItemRow } from "../items/write.ts";
import { insertMessage, type ConversationRow, type MessageRow } from "../conversations.ts";
import { workspaceAccess } from "../workspace-scope.ts";

export type AgentTaskDeps = Pick<AppDeps, "db" | "broker" | "containers" | "chats">;
type Writer = { id: string; name: string; email: string };

/** Does this message make a task, rather than ask a question? */
export const makesTask = (conv: Pick<ConversationRow, "kind">, row: Pick<MessageRow, "threadRootId">): boolean => conv.kind === "channel" && !row.threadRootId;

const KEY_LINK = /(?:^|[^\w#])#([A-Z][A-Z0-9]{0,9}-\d+)\b/g;

/** The title an item gets from a message: its first line without the `@handles` and references. */
export function titleOf(body: string): string {
	const handles = AGENT_HANDLES.map((a) => a.handle).join("|");
	const line =
		body
			.replace(/\[\[[^\]]*\]\]\(([^)]*)\)/g, "$1")
			.replace(new RegExp(`(^|\\s)@(${handles})\\b[,:]?`, "gi"), "$1")
			.split("\n")
			.map((l) => l.trim())
			.find((l) => l.length > 0) ?? "";
	return (line || "Task from a message").slice(0, 200);
}

/** The item the message links (`#FJB-212`, or a task reference), when the writer may edit it. */
async function linkedItem(deps: AgentTaskDeps, conv: ConversationRow, row: MessageRow, writerId: string): Promise<ItemRow | null> {
	const { db } = deps;
	const keys = [...row.body.matchAll(KEY_LINK)].map((m) => m[1]!);
	const taskIds = referencesOfMarkdown(row.body)
		.filter((r) => r.kind === "task")
		.map((r) => r.id);
	for (const key of keys) {
		const found = await resolveItem(db, conv.orgId, key, conv.workspaceId);
		if (!found) continue;
		const access = await workspaceAccess(db, writerId, found.projectId);
		if (access && canEditWorkspace(access.role)) return ((await db.select().from(item).where(eq(item.id, found.id)))[0] as ItemRow | undefined) ?? null;
	}
	for (const taskId of taskIds) {
		const [it] = await db.select().from(item).where(and(eq(item.orgId, conv.orgId), eq(item.taskId, taskId)));
		const access = it && (await workspaceAccess(db, writerId, it.projectId));
		if (it && access && canEditWorkspace(access.role)) return it;
	}
	return null;
}

/**
 * Makes (or finds) the item, starts work on `accountId`, marks the message and answers in its thread. Returns the
 * item and what Start work did.
 */
export async function messageToTask(deps: AgentTaskDeps, conv: ConversationRow, row: MessageRow, writer: Writer, input: { provider: string; accountId: string }): Promise<{ item: ItemRow; work: WorkResult; reply: MessageRow }> {
	const { db } = deps;
	const access = await workspaceAccess(db, writer.id, conv.workspaceId);
	if (!access || !canEditWorkspace(access.role)) throw new RequestError(403, "task_not_allowed", "Only people who can edit this project can hand work to an agent.");

	let target = await linkedItem(deps, conv, row, writer.id);
	if (!target) {
		const files = row.attachments.length ? `\n\nAttached:\n${row.attachments.map((p) => `- [[upload:${p}]](${p.split("/").at(-1) ?? p})`).join("\n")}` : "";
		const made = await createItem(deps, { orgId: conv.orgId, projectId: conv.workspaceId }, { title: titleOf(row.body), body: `${row.body}${files}`, createdBy: writer.id, assigneeUserId: writer.id });
		target = made.row;
	}
	await db.update(conversationMessage).set({ taskItemId: target.id }).where(eq(conversationMessage.id, row.id));
	const work = await startWork(deps, target, writer, StartWork.parse({ agentAccountId: input.accountId }));

	const [p] = await db.select({ key: project.key }).from(project).where(eq(project.id, target.projectId));
	const key = itemKey(p?.key ?? null, target.number);
	const said = work.outcome === "queued" ? "queued" : work.outcome === "planning" ? "is planning" : "started";
	const name = AGENT_HANDLES.find((a) => a.provider === input.provider)?.name ?? input.provider;
	const reply = await insertMessage(
		deps,
		conv,
		{ userId: writer.id, body: `${name} ${said} on [[task:${target.taskId ?? target.id}]](${key}) ${target.title}`, threadRootId: row.id, taskItemId: target.id, agentTurnId: `task_${target.id}`, agentMeta: { label: input.provider, provider: input.provider, read: [] } },
		conv.name ?? "Channel",
	);
	return { item: target, work, reply };
}
