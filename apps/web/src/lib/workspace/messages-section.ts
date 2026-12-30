import type { ConversationDto } from "@yard/shared/contract";
import type { NavKindSection } from "@yard/shared/ui";

/** A conversation as the sidebar names it: its name; a channel's `#` is its icon, as in the prototype. */
const labelOf = (c: Pick<ConversationDto, "name">): string => c.name;

/** How many conversations the sidebar's Messages section shows before "All messages". */
export const MESSAGES_SHOWN = 6;

/** What the heading's "+" and ⋯ start: a direct message or a channel. */
export type NewConversation = "dm" | "channel";

/** The inbox with its composer open on a new conversation of that kind (`?new=dm`). */
export const newConversationHref = (inboxHref: string, kind: NewConversation): string => `${inboxHref}?new=${kind}`;

/**
 * The sidebar's Messages section: unread conversations first, then the most recent; unread rows are bold with a count
 * and a dot, read ones muted. With `start`, its heading has a "+" that starts a new message (as Slack's and Discord's
 * Direct messages do) and a ⋯ with the other ways to start one, as a Resources folder's heading has.
 */
export function messagesSection(conversations: ConversationDto[], inboxHref: string, openId: string | null, start?: (kind: NewConversation) => void): NavKindSection {
	const ranked = [...conversations].sort((a, b) => Number(b.unread > 0 && !b.muted) - Number(a.unread > 0 && !a.muted));
	return {
		id: "messages",
		label: "Messages",
		...(start && {
			add: { label: "New message", onselect: () => start("dm") },
			menu: [
				{ id: "dm", label: "New direct message", icon: "at-sign" as const, onselect: () => start("dm") },
				{ id: "channel", label: "New channel", icon: "hash" as const, onselect: () => start("channel") },
			],
		}),
		items: ranked.slice(0, MESSAGES_SHOWN).map((c) => {
			const unread = c.unread > 0 && !c.muted;
			return {
				id: `conversation:${c.id}`,
				title: labelOf(c),
				href: `${inboxHref}?c=${encodeURIComponent(c.id)}`,
				icon: c.kind === "channel" ? "hash" : "user",
				current: openId === c.id,
				count: unread ? c.unread : undefined,
				unread,
			};
		}),
		total: conversations.length,
		more: conversations.length > MESSAGES_SHOWN ? { label: "All messages", href: inboxHref } : undefined,
		empty: "No conversations yet",
	};
}


/** Messages goes right after Active (or first when there is no Active section), as in the spec's section order. */
export function withMessages(sections: NavKindSection[], messages: NavKindSection): NavKindSection[] {
	const at = sections.findIndex((section) => section.id === "active") + 1;
	return [...sections.slice(0, at), messages, ...sections.slice(at)];
}
