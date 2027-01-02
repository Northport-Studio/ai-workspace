/**
 * The agent chats of a scope (Runs › Chats): every conversation with an agent that works now or did lately, whatever
 * it was started for, and of one automation (the chat beside it). Read again as chats move on. Made by a page.
 */
import type { AgentChatRow, ChatAttachment } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";

export interface AgentChatsClient {
	list(org: string, query: { project?: string; automation?: string; limit?: number }): Promise<AgentChatRow[]>;
	follow(projects: readonly string[], on: () => void): () => void;
}

const EVENTS = new Set(["chat.status", "chat.created", "chat.closed", "chat.queue", "chat.message"]);

export const agentChatsApi: AgentChatsClient = {
	list: async (org, query) => (await unwrap(api.GET("/v1/orgs/{org}/agent-chats", { params: { path: { org }, query } }))).chats as AgentChatRow[],
	follow: (projects, on) => {
		hub.start();
		const offs = projects.map((p) => hub.subscribe(`ws:${p}`, (event) => void (EVENTS.has(event.name) && on())));
		return () => offs.forEach((off) => off());
	},
};

export interface AgentChatsScope {
	org: string | null;
	/** One project; null: every project in `projects`. */
	project: string | null;
	projects: readonly string[];
}

export type ChatsShow = "all" | "working" | "mine";

/** What a chat is about, in words: the item whose box it works in, else what it is attached to. */
export const chatAbout = (c: AgentChatRow): { id: string; kind: ChatAttachment["kind"]; key: string | null; title: string }[] => [
	...(c.item ? [{ ...c.item, kind: "item" as const }] : []),
	...c.attached.filter((a) => a.id !== c.item?.id).map((a) => ({ id: a.id, kind: a.kind, key: a.key, title: a.title })),
];

export class AgentChats {
	rows = $state.raw<AgentChatRow[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	show = $state<ChatsShow>("all");
	query = $state("");
	#asked = 0;

	constructor(
		private readonly scope: () => AgentChatsScope,
		private readonly client: AgentChatsClient = agentChatsApi,
	) {}

	readonly working: AgentChatRow[] = $derived(this.rows.filter((c) => c.working || c.status === "awaiting_input"));

	readonly shown: AgentChatRow[] = $derived.by(() => {
		const q = this.query.trim().toLowerCase();
		const from = this.show === "working" ? this.working : this.show === "mine" ? this.rows.filter((c) => c.mine) : this.rows;
		return q ? from.filter((c) => [c.title, c.owner?.name ?? "", ...chatAbout(c).flatMap((a) => [a.key ?? "", a.title])].join(" ").toLowerCase().includes(q)) : from;
	});

	async load(): Promise<void> {
		const { org, project } = this.scope();
		if (!org) return;
		const ask = ++this.#asked;
		try {
			const rows = await this.client.list(org, { ...(project ? { project } : {}), limit: 100 });
			if (ask !== this.#asked) return;
			this.rows = rows;
			this.error = null;
		} catch (err) {
			if (ask === this.#asked) this.error = errorText(err);
		} finally {
			if (ask === this.#asked) this.loaded = true;
		}
	}

	/** Reads the list and keeps it fresh; returns what stops it. */
	start(): () => void {
		void this.load();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const again = () => {
			clearTimeout(timer);
			timer = setTimeout(() => void this.load(), 600);
		};
		const { project, projects } = this.scope();
		const off = this.client.follow(project ? [project] : projects, again);
		// The step of a working chat is in no event of its own.
		const tick = setInterval(() => this.working.length && void this.load(), 8000);
		return () => {
			clearTimeout(timer);
			clearInterval(tick);
			off();
		};
	}
}
