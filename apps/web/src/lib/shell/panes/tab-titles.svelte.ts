/**
 * Tab titles that are not in the object registry (F42): a Chat tab (`/[org]/chat/cnv_…`) is named by its
 * conversation, a channel as `# shed` and a DM by the person (the conversation's `name` is the other person for the
 * caller). Each id is asked once (`GET /v1/conversations/{id}`); the answer is kept. The shell's tab lookup sends
 * `conversation:<id>` addresses here and the rest to the object registry.
 */
import type { ConversationDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export type ConversationFetch = (id: string) => Promise<Pick<ConversationDto, "kind" | "name">>;

export interface TitleEntry {
	state: "loading" | "ok" | "missing";
	object: { title: string | null } | null;
}

/** A chat with an agent (`cht_…`) is named by its title, else by what it was first asked, as a DM is by the person. */
const viaApi: ConversationFetch = async (id) => {
	if (!id.startsWith("cht_")) return unwrap(api.GET("/v1/conversations/{id}", { params: { path: { id } } }));
	const chat = await unwrap(api.GET("/v1/chats/{id}", { params: { path: { id } } }));
	const asked = chat.messages.find((m) => m.role === "user")?.text.split("\n")[0]?.slice(0, 60);
	return { kind: "dm", name: chat.blockTitle || asked || "Agent" };
};

/** `# shed` for a channel or a project's, the name for a DM. */
export const conversationTitle = (c: Pick<ConversationDto, "kind" | "name">): string => (c.kind === "channel" || c.kind === "project" ? `# ${c.name}` : c.name);

export const CONVERSATION_ADDRESS = "conversation:";

export class ConversationTitles {
	#entries = $state.raw<Map<string, TitleEntry>>(new Map());
	#asked = new Set<string>();
	readonly #fetch: ConversationFetch;

	constructor(fetch: ConversationFetch = viaApi) {
		this.#fetch = fetch;
	}

	/** What `id` is called: `loading` until the answer comes (and asks for it). Safe to call while drawing. */
	get(id: string): TitleEntry {
		const found = this.#entries.get(id);
		if (found) return found;
		if (!this.#asked.has(id)) {
			this.#asked.add(id);
			queueMicrotask(() => void this.#load(id));
		}
		return { state: "loading", object: null };
	}

	/** Forgets `id` (renamed): the next `get` asks again. */
	invalidate(id: string): void {
		this.#asked.delete(id);
		if (!this.#entries.has(id)) return;
		const next = new Map(this.#entries);
		next.delete(id);
		this.#entries = next;
	}

	async #load(id: string): Promise<void> {
		let entry: TitleEntry;
		try {
			entry = { state: "ok", object: { title: conversationTitle(await this.#fetch(id)) } };
		} catch {
			entry = { state: "missing", object: null };
		}
		this.#entries = new Map(this.#entries).set(id, entry);
	}
}

/** The shell's tab lookup: a conversation's address from `titles`, anything else from `objects`. */
export function tabLookup<T extends { state: string; object: { title: string | null } | null }>(titles: ConversationTitles, objects: (address: string) => T): (address: string) => TitleEntry | T {
	return (address) => (address.startsWith(CONVERSATION_ADDRESS) ? titles.get(address.slice(CONVERSATION_ADDRESS.length)) : objects(address));
}
