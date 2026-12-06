import type { ConversationDto } from "@yard/shared/contract";
import type { NavKindSection } from "@yard/shared/ui";

/** A conversation as the sidebar names it: its name; a channel's `#` is its icon, as in the prototype. */
const labelOf = (c: Pick<ConversationDto, "name">): string => c.name;

/** How many conversations the sidebar's Messages section shows before "All messages". */
export const MESSAGES_SHOWN = 6;

/**
 * The sidebar's Messages section: unread conversations first, then the most recent; unread rows are bold with a count
 * and a dot, read ones muted. Its heading goes to the Inbox, and its "+" starts a message (`onnew`).
 */
export function messagesSection(conversations: ConversationDto[], inboxHref: string, openId: string | null, onnew?: () => void): NavKindSection {
	const ranked = [...conversations].sort((a, b) => Number(b.unread > 0 && !b.muted) - Number(a.unread > 0 && !a.muted));
	return {
		id: "messages",
		label: "Messages",
		href: inboxHref,
		...(onnew ? { add: { label: "New message", onselect: onnew } } : {}),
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
