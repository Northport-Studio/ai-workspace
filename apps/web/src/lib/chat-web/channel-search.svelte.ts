/**
 * Search in one channel (W36): the field in the channel's head asks the API (`/conversations/{id}/search`, the whole
 * conversation and its threads, not only what is loaded), a moment after typing stops or at once on Enter. A hit opens
 * where it is: its thread, or the main line with older pages loaded until it is there.
 */
import type { ConversationMessageDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export interface ChannelSearchDeps {
	/** The messages of the conversation that hold `q`, newest first. */
	search: (conversationId: string, q: string) => Promise<{ messages: ConversationMessageDto[]; more: boolean }>;
	/** How long typing must stop before it searches (ms). */
	wait?: number;
}

export const apiChannelSearch = (conversationId: string, q: string) => unwrap(api.GET("/v1/conversations/{id}/search", { params: { path: { id: conversationId }, query: { q } } }));

export class ChannelSearch {
	/** The field is open in the head. */
	open = $state(false);
	query = $state("");
	results = $state.raw<ConversationMessageDto[]>([]);
	/** More hits than shown. */
	more = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	/** What the results are for (null before the first search). */
	searched = $state<string | null>(null);
	#timer: ReturnType<typeof setTimeout> | null = null;
	#asked = 0;

	constructor(
		readonly conversationId: string,
		readonly deps: ChannelSearchDeps = { search: apiChannelSearch },
	) {}

	show(): void {
		this.open = true;
	}

	close(): void {
		this.open = false;
		this.#cancel();
		this.query = "";
		this.results = [];
		this.searched = null;
		this.error = null;
		this.more = false;
	}

	/** Typing: searches once it stops; an empty field clears the results. */
	type(value: string): void {
		this.query = value;
		this.#cancel();
		if (!value.trim()) {
			this.#asked++;
			this.results = [];
			this.searched = null;
			this.loading = false;
			return;
		}
		this.#timer = setTimeout(() => void this.run(), this.deps.wait ?? 250);
	}

	/** Enter, or the wait after typing: asks the API; an answer to an older query is dropped. */
	async run(): Promise<void> {
		this.#cancel();
		const q = this.query.trim();
		if (!q) return;
		const asked = ++this.#asked;
		this.loading = true;
		try {
			const page = await this.deps.search(this.conversationId, q);
			if (asked !== this.#asked) return;
			this.results = page.messages;
			this.more = page.more;
			this.searched = q;
			this.error = null;
		} catch (err) {
			if (asked !== this.#asked) return;
			this.error = errorText(err);
		} finally {
			if (asked === this.#asked) this.loading = false;
		}
	}

	#cancel(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}
}
