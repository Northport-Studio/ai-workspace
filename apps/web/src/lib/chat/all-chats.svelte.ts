/**
 * "All chats": every chat of the workspace this person may read, grouped by the place it belongs to (the workspace,
 * projects, docs, prototypes, canvases, goals), with what each is doing. Read from `GET /v1/workspaces/{ws}/chats/all`
 * and read again (a moment later, once) whenever the workspace channel says a chat changed.
 */
import type { components } from "@yard/shared/client";
import type { StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/state/nav.ts";
import { relativeTime } from "#lib/workspace/time.ts";

export type ChatOverviewDto = components["schemas"]["ChatOverview"];

/** The groups of the page, in its order, with the kind tag each is drawn with. */
export const CHAT_GROUPS = [
	{ id: "workspace", label: "Workspace", kind: "workspace" },
	{ id: "projects", label: "Projects", kind: "project" },
	{ id: "docs", label: "Docs", kind: "doc" },
	{ id: "prototypes", label: "Prototypes", kind: "prototype" },
	{ id: "canvases", label: "Canvases", kind: "canvas" },
	{ id: "goals", label: "Goals", kind: "goal" },
] as const;
export type ChatGroupId = (typeof CHAT_GROUPS)[number]["id"];

const GROUP_OF: Record<ChatOverviewDto["place"]["kind"], ChatGroupId> = { workspace: "workspace", project: "projects", doc: "docs", prototype: "prototypes", canvas: "canvases", investigation: "canvases", goal: "goals" };

/** One row: "<place> · <chat>", "<who> · <last line>", and what it is doing. */
export interface ChatRow {
	chat: ChatOverviewDto;
	group: ChatGroupId;
	title: string;
	line: string;
	/** "answering", "working", "needs you", or how long ago it was active. */
	state: { label: string; tone: StatusTone; busy: boolean } | { label: string; tone: null; busy: false };
}

/** What a chat is doing, as the row says it. */
export function chatState(chat: Pick<ChatOverviewDto, "status" | "place" | "lastActivityAt">, now = Date.now()): ChatRow["state"] {
	if (chat.status === "running") return { label: chat.place.kind === "workspace" || chat.place.kind === "doc" ? "answering" : "working", tone: "info", busy: true };
	if (chat.status === "awaiting_input") return { label: "needs you", tone: "warn", busy: false };
	if (chat.status === "error") return { label: "stopped", tone: "danger", busy: false };
	return { label: relativeTime(chat.lastActivityAt, now), tone: null, busy: false };
}

/**
 * The rows of the page, by group, each group newest first. A doc's chat is named by `docTitle` (the loaded library's
 * title, which follows edits live), else by the title the API read, else "A doc".
 */
export function chatRows(chats: readonly ChatOverviewDto[], docTitle: (id: string) => string | null, query = "", now = Date.now()): Record<ChatGroupId, ChatRow[]> {
	const rows: Record<ChatGroupId, ChatRow[]> = { workspace: [], projects: [], docs: [], prototypes: [], canvases: [], goals: [] };
	const q = query.trim().toLowerCase();
	for (const chat of chats) {
		const group = GROUP_OF[chat.place.kind];
		const name = chat.place.kind === "doc" ? (chat.place.id ? docTitle(chat.place.id) : null) || chat.place.name || "A doc" : chat.place.name;
		const own = chat.title ?? (chat.owner?.name ? `${chat.owner.name}'s` : "New chat");
		const title = group === "workspace" ? own : `${name ?? "Untitled"} · ${own}`;
		const line = chat.last ? `${chat.last.who} · ${chat.last.text}` : "Nothing said yet";
		if (q && !`${title} ${line}`.toLowerCase().includes(q)) continue;
		rows[group].push({ chat, group, title, line, state: chatState(chat, now) });
	}
	return rows;
}

export class AllChats {
	chats = $state.raw<ChatOverviewDto[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#off: (() => void) | null = null;
	#again: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly workspaceId: string) {}

	async load(): Promise<void> {
		try {
			const { chats } = await unwrap(api.GET("/v1/workspaces/{ws}/chats/all", { params: { path: { ws: this.workspaceId } } }));
			this.chats = chats;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Follows the workspace's chat notices while the page shows; returns the stop. */
	follow(): () => void {
		void this.load();
		this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (!event.name.startsWith("chat.") || this.#again) return;
			this.#again = setTimeout(() => {
				this.#again = null;
				void this.load();
			}, 400);
		});
		return () => {
			this.#off?.();
			this.#off = null;
			if (this.#again) clearTimeout(this.#again);
			this.#again = null;
		};
	}
}
