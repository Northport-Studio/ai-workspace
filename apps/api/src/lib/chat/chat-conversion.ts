/**
 * Every chat with no place of its own becomes a project (decision D2). Runs at start-up because a SQL migration cannot
 * make a project's directory; nor does this: the directory and box are made when the project's next message is sent
 * (`Containers.begin`). A chat that has a container is never looked at again, so running it twice changes nothing.
 */
import { titleFromInstructions } from "@yard/shared";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { chat, chatMessage, chatQueue, container } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { type ChatRow, chatScopeOf } from "./engine.ts";

/** Stands in `cli_sessions` for the session the old chat had, so the project's first session is handed everything said. */
export const CONVERTED_SESSION = "converted";

export async function convertOldChats(deps: AppDeps): Promise<{ converted: number; closed: number }> {
	const { db, containers } = deps;
	const rows = await db
		.select()
		.from(chat)
		.where(and(isNull(chat.containerId), isNull(chat.blockId), eq(chat.kind, "main"), or(isNull(chat.scope), eq(chat.scope, "doc"))))
		.orderBy(asc(chat.createdAt), asc(chat.id));
	let converted = 0;
	let closed = 0;
	for (const row of rows) {
		const scope = chatScopeOf(row).scope;
		const old = scope === "investigation" || (scope === "project" && !row.containerId);
		if (!old) continue;
		const [first] = await db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, row.id), eq(chatMessage.role, "user"))).orderBy(asc(chatMessage.seq)).limit(1);
		const [any] = await db.select({ id: chatMessage.id }).from(chatMessage).where(eq(chatMessage.chatId, row.id)).limit(1);
		const [queued] = await db.select({ text: chatQueue.text }).from(chatQueue).where(eq(chatQueue.chatId, row.id)).orderBy(asc(chatQueue.createdAt)).limit(1);
		if (!any && !queued) {
			// Nothing was said: there is nothing to keep as a project.
			if (!row.closedAt) {
				await db.update(chat).set({ closedAt: new Date() }).where(eq(chat.id, row.id));
				closed++;
			}
			continue;
		}
		const made = await convertOne(deps, row, first?.text ?? queued?.text ?? row.blockTitle ?? "", await containers.freeSlugFor(row.workspaceId, titleOf(row, first?.text ?? queued?.text ?? "")));
		if (made) converted++;
	}
	// A child thread or a second opinion goes where its parent went.
	await db.execute(sql`update chat set container_id = parent.container_id from chat parent where chat.parent_chat_id = parent.id and chat.container_id is null and chat.block_id is null and parent.container_id is not null`);
	if (converted || closed) console.log(JSON.stringify({ tag: "chats_converted", converted, closed }));
	return { converted, closed };
}

const titleOf = (row: ChatRow, text: string): string => row.blockTitle || titleFromInstructions(text) || "Earlier conversation";

async function convertOne(deps: AppDeps, row: ChatRow, instructions: string, slug: string): Promise<boolean> {
	const now = new Date();
	class Taken extends Error {}
	return deps.db.transaction(async (tx) => {
		const [made] = await tx
			.insert(container)
			.values({
				workspaceId: row.workspaceId,
				slug,
				title: titleOf(row, instructions),
				instructions: "",
				flow: "direct",
				status: "draft",
				agentState: "idle",
				createdBy: row.userId,
				unstarted: true,
				namedAt: now,
				convertedAt: now,
				closedAt: row.closedAt,
				// An investigation's tab stays: it shows as the project's canvas.
				sourceSheetId: row.sheetId,
				sourceDocId: row.docId,
				createdAt: row.createdAt,
			})
			.returning({ id: container.id });
		const seen = row.nextSeq - 1;
		const [moved] = await tx
			.update(chat)
			.set({
				containerId: made!.id,
				sheetId: null,
				scope: null,
				// A new session in the project's box, told what the old one had seen.
				cliSession: null,
				cliSessions: { [CONVERTED_SESSION]: { provider: "", accountId: null, agentId: null, sessionId: null, seq: seen } },
				status: row.status === "awaiting_input" ? "awaiting_input" : "idle",
				turnId: null,
			})
			.where(and(eq(chat.id, row.id), isNull(chat.containerId)))
			.returning({ id: chat.id });
		// Another instance took this chat at the same time: nothing of this attempt stays.
		if (!moved) throw new Taken();
		return true;
	}).catch((err) => {
		if (err instanceof Taken) return false;
		throw err;
	});
}
