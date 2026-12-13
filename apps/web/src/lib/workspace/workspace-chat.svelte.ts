/**
 * The workspace chat (round 3 "workspace-chat"): one place to just write. Its chats belong to no project, doc or block;
 * their agent runs on the workspace's box and has the workspace's and the mods' tools, so it answers, and makes tickets,
 * projects, mods or research when the work needs one. Ask mode is gone: a question goes here.
 * Each person has their own chats; History lists them, newest first. A new chat exists from its first message.
 */
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { relativeTime } from "#lib/workspace/time.ts";

/** The `blockLog` key the session shows a workspace chat under. */
export const WORKSPACE_CHAT = "workspace-chat";

export interface WorkspaceChatEntry {
	id: string;
	title: string;
	/** "4 messages · 2 hours ago". */
	detail: string;
	working: boolean;
}

/** This person's workspace chats among a workspace's chats: no project, doc, block or tab of its own; newest first. */
export function workspaceChatsOf(chats: readonly ChatSummaryDto[], me: string, now = Date.now()): WorkspaceChatEntry[] {
	return chats
		.filter((chat) => !chat.containerId && !chat.docId && !chat.blockId && !chat.sheetId && (chat.kind ?? "main") === "main" && chat.scope === "workspace" && chat.owner?.id === me && chat.messages > 0)
		.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || (a.id < b.id ? 1 : -1))
		.map((chat) => ({
			id: chat.id,
			title: chat.title?.trim() || "New chat",
			detail: `${chat.messages === 1 ? "1 message" : `${chat.messages} messages`} · ${relativeTime(chat.lastActivityAt, now)}`,
			working: chat.status === "running" || chat.status === "background",
		}));
}

/** The title a new chat is made with: the start of its first message. */
export const chatTitleOf = (text: string): string => (text.split("\n").find((line) => line.trim()) ?? "").trim().slice(0, 80) || "New chat";

export class WorkspaceChats {
	all = $state.raw<ChatSummaryDto[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);

	constructor(
		private readonly workspaceId: string,
		private readonly me: () => string | null,
	) {}

	get entries(): WorkspaceChatEntry[] {
		const me = this.me();
		return me ? workspaceChatsOf(this.all, me) : [];
	}

	async load(): Promise<void> {
		try {
			this.all = (await unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws: this.workspaceId }, query: { doc: "none" } } }))).chats;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** A new workspace chat, named from its first message: its id, or null (`error` says why). */
	async create(text: string): Promise<string | null> {
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/chats", { params: { path: { ws: this.workspaceId } }, body: { title: chatTitleOf(text) } }));
			void this.load();
			return made.id;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}
}

