/**
 * The passages of a doc that conversations discuss, for its editor to mark: each message link to the doc that keeps a
 * quote (`entity_link.quote`, written when a message quotes a passage) is read once for its conversation, and the
 * links are grouped by passage and conversation ("2 in #frontend"). A click on a pill docks that conversation at the
 * first of those messages.
 */
import type { EntityLinkDto } from "@yard/shared/contract";
import type { DiscussedPassage } from "#lib/editor/discussed-passages.ts";
import { api, unwrap } from "#lib/api.ts";
import { conversationDock } from "./dock.svelte.ts";

export interface DiscussionLink {
	messageId: string;
	quote: string;
}

/** The message links to a doc that quote a passage of it. */
export function discussionLinks(incoming: readonly EntityLinkDto[]): DiscussionLink[] {
	const out: DiscussionLink[] = [];
	for (const link of incoming) {
		if (link.from.kind !== "conversation-message" || !link.quote?.trim()) continue;
		out.push({ messageId: link.from.key.slice("conversation-message:".length), quote: link.quote });
	}
	return out;
}

/** Links grouped by passage and conversation, in the order first seen: the conversation's label and how many. */
export function groupDiscussions(links: readonly DiscussionLink[], conversationOf: (messageId: string) => string | null | undefined, labelOf: (conversationId: string) => string): { quote: string; conversationId: string; messageId: string; label: string }[] {
	const groups = new Map<string, { quote: string; conversationId: string; messageId: string; count: number }>();
	for (const link of links) {
		const conversationId = conversationOf(link.messageId);
		if (!conversationId) continue;
		const key = `${conversationId}|${link.quote}`;
		const group = groups.get(key);
		if (group) group.count += 1;
		else groups.set(key, { quote: link.quote, conversationId, messageId: link.messageId, count: 1 });
	}
	return [...groups.values()].map((g) => ({ quote: g.quote, conversationId: g.conversationId, messageId: g.messageId, label: `${g.count} in ${labelOf(g.conversationId)}` }));
}

export class DocDiscussions {
	/** Message → its conversation; null when it cannot be read (deleted, or not the reader's). */
	#conversations = $state.raw(new Map<string, string | null>());
	#links = $state.raw<readonly DiscussionLink[]>([]);

	/** What the editor marks; the labels follow the conversations' names. */
	readonly passages = $derived.by((): DiscussedPassage[] =>
		groupDiscussions(this.#links, (id) => this.#conversations.get(id), (id) => conversationDock.labelOf(id)).map((g) => ({
			quote: g.quote,
			label: g.label,
			onopen: () => conversationDock.dock(g.conversationId, g.messageId),
		})),
	);

	/** The doc's incoming links changed: messages not read yet are read for their conversation. */
	async update(incoming: readonly EntityLinkDto[]): Promise<void> {
		const links = discussionLinks(incoming);
		const unknown = [...new Set(links.map((l) => l.messageId))].filter((id) => !this.#conversations.has(id));
		const read = await Promise.all(
			unknown.map(async (id): Promise<[string, string | null]> => {
				try {
					return [id, (await unwrap(api.GET("/v1/conversation-messages/{id}", { params: { path: { id } } }))).conversationId];
				} catch {
					return [id, null];
				}
			}),
		);
		if (read.length) this.#conversations = new Map([...this.#conversations, ...read]);
		this.#links = links;
	}
}
