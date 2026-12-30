/**
 * Agent DMs (plan W37), the plain parts: which chats are my agent DMs, and the first message of a fork. The old
 * workspace chats are these DMs as they are (no copy, no migration): a chat of mine with no project, doc or block of
 * its own, in one of the org's projects.
 */
import type { ChatSummaryDto } from "#lib/chat/chat-model.ts";
import { api, unwrap } from "#lib/api.ts";
import { workspaceChatsOf } from "#lib/workspace/workspace-chat.svelte.ts";
import type { ChatProject } from "./chat-model.ts";

/** An agent DM in the sidebar and History: one of my workspace chats. */
export interface AgentDmEntry {
	id: string;
	workspaceId: string;
	title: string;
	/** "4 messages · 2 hours ago · North". */
	detail: string;
	working: boolean;
}

/** My agent DMs across the org's projects, newest first. */
export async function loadAgentDms(projects: readonly ChatProject[], me: string, now = Date.now()): Promise<AgentDmEntry[]> {
	const lists = await Promise.all(
		projects.map(async (p) => {
			try {
				const { chats } = await unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws: p.id }, query: { doc: "none" } } }));
				return agentDmsOf(chats, me, p, now);
			} catch {
				return [];
			}
		}),
	);
	return lists
		.flat()
		.sort((a, b) => b.at.localeCompare(a.at))
		.map(({ at: _at, ...entry }) => entry);
}

/** One project's chats as agent DMs: my workspace chats there (`workspaceChatsOf`), newest first. */
export function agentDmsOf(chats: readonly ChatSummaryDto[], me: string, project: Pick<ChatProject, "id" | "name">, now = Date.now()): (AgentDmEntry & { at: string })[] {
	const at = new Map(chats.map((c) => [c.id, c.lastActivityAt]));
	return workspaceChatsOf(chats, me, now).map((e) => ({ id: e.id, workspaceId: project.id, title: e.title, detail: `${e.detail} · ${project.name}`, working: e.working, at: at.get(e.id) ?? "" }));
}

/** The last messages of a chat as the first message of a fork: what was said, quoted, then what to do next. */
export function forkText(messages: readonly { role: string; text: string }[], next: string, limit = 12): string {
	const said = messages
		.filter((m) => (m.role === "user" || m.role === "agent") && m.text.trim())
		.slice(-limit)
		.map((m) => `${m.role === "user" ? "Me" : "Agent"}: ${m.text.trim().slice(0, 1200)}`);
	const quote = said.length ? `Continuing from an earlier chat. What was said:\n\n${said.map((line) => `> ${line.replace(/\n/g, "\n> ")}`).join("\n>\n")}\n\n` : "";
	return `${quote}${next.trim() || "Take that in, then wait for my next message."}`;
}
