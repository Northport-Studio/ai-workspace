/**
 * Asking for research: an ordinary agent chat of the person who asks, in the project, titled `Research: <topic>` and
 * sent the topic at once. No item is made. What the agent does with it is in its prompt (`RESEARCH`, `RESEARCH_HOW` in
 * `lib/chat/prompt-guides.ts`), the same for a person who types "research …" in any other chat. The title is what
 * lists these chats as "being researched" on the research page (`askedIn`).
 */
import type { AgentChoice, Research, ResearchAsked } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull, like } from "drizzle-orm";
import { chat, user } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { attachmentsOf } from "../chat/attach.ts";
import { LIMITS } from "../rate-limit.ts";
import { requireLive, type WorkspaceRow } from "../workspace-scope.ts";

const TITLE = "Research: ";
/** A chat that has ended stays listed this long, so the person who asked sees that it did. */
const LISTED_MS = 24 * 60 * 60_000;
const LISTED_MAX = 30;

/** The topic without a leading "research …", which the title and the message say themselves. */
const topicOf = (topic: string) => topic.trim().replace(/^research(?:\s*:|\b)\s*(?=\S)/i, "").trim();

/** The research a person asks for, as the chat's first message: their own words. */
export const askText = (topic: string): string => TITLE + topicOf(topic);

/** The chat's title: the topic's first line, cut at a word. */
export function askTitle(topic: string): string {
	const line = topicOf(topic).split("\n")[0]!.replace(/\s+/g, " ").trim();
	if (line.length <= 120) return TITLE + line;
	const cut = line.slice(0, 120);
	return `${TITLE}${cut.slice(0, Math.max(cut.lastIndexOf(" "), 60))}…`;
}

type Sender = typeof user.$inferSelect;
export type ResearchAskDeps = Pick<AppDeps, "db" | "chats" | "links" | "agents" | "limiter">;

/** Starts the chat and sends the message. Nothing is made when the computer is offline or no agent can answer. */
export async function askResearch(deps: ResearchAskDeps, ws: WorkspaceRow, sender: Sender, ask: { title: string; text: string; choice: AgentChoice }): Promise<{ chatId: string }> {
	requireLive({ workspace: ws }, (id) => deps.links.isOnline(id));
	await deps.agents.resolve(sender.id, ask.choice, await deps.agents.defaultsFor(ws, null));
	await deps.limiter.hit(`chat:${sender.id}`, LIMITS.chatSend);
	const row = await deps.chats.create(ws.id, null, sender.id, { title: ask.title });
	await deps.chats.send(row, sender, { text: ask.text, ...ask.choice });
	return { chatId: row.id };
}

/** What the agent is asked when research is checked again: it revises the doc it has. */
export function refreshText(row: Pick<Research, "id" | "title" | "version">, purpose?: string): string {
	return [
		`Research “${row.title}” again and bring it up to date.`,
		"",
		`It is filed as ${row.id}, v${row.version}: read it with \`yard research show ${row.id}\`, check each source again, look for newer work, and save the whole doc with \`yard research update ${row.id} --file <md>\` and every source. Do not file a new doc for it. Say here what changed.`,
		...(purpose ? ["", purpose] : []),
	].join("\n");
}

/** The research being worked on in `projectIds`: chats that work, wait for an answer, failed, or ended within a day. */
export async function askedIn(deps: Pick<AppDeps, "db" | "chats">, projectIds: readonly string[], now = Date.now()): Promise<ResearchAsked[]> {
	if (!projectIds.length) return [];
	const rows = await deps.db
		.select({ row: chat, name: user.name })
		.from(chat)
		.leftJoin(user, eq(user.id, chat.userId))
		.where(and(inArray(chat.workspaceId, [...projectIds]), eq(chat.kind, "main"), isNull(chat.containerId), isNull(chat.blockId), isNull(chat.closedAt), like(chat.blockTitle, `${TITLE}%`)))
		.orderBy(desc(chat.createdAt))
		.limit(LISTED_MAX);
	const attached = await attachmentsOf(deps.db, rows.map((r) => r.row.id));
	const out: ResearchAsked[] = [];
	for (const { row, name } of rows) {
		const working = row.status === "background" || row.status === "terminal" || (await deps.chats.working(row));
		const status: ResearchAsked["status"] = working ? "working" : row.status === "awaiting_input" ? "asks" : row.status === "error" ? "failed" : "done";
		if (status !== "working" && status !== "asks" && now - row.createdAt.getTime() > LISTED_MS) continue;
		const made = attached.get(row.id)?.findLast((a) => a.kind === "research");
		out.push({
			made: made ? { title: made.title, docId: made.id } : null,
			chatId: row.id,
			projectId: row.workspaceId,
			topic: row.blockTitle!.slice(TITLE.length),
			by: row.userId ? { id: row.userId, name: name ?? "Someone" } : null,
			status,
			step: working ? (deps.chats.runningAgent(row.id)?.step ?? null) : null,
			askedAt: row.createdAt.toISOString(),
		});
	}
	return out;
}
