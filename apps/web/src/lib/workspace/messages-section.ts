import type { ConversationDto } from "@yard/shared/contract";
import type { NavKindSection } from "@yard/shared/ui";

/** A conversation as the sidebar names it: `#name` for a channel (as `conversationLabel`). */
const labelOf = (c: Pick<ConversationDto, "kind" | "name">): string => (c.kind === "channel" ? `#${c.name}` : c.name);

/** How many conversations the sidebar's Messages section shows before "All messages". */
export const MESSAGES_SHOWN = 6;

/** The sidebar's Messages section: unread conversations first, then the most recent; unread rows are bold with a count. */
export function messagesSection(conversations: ConversationDto[], inboxHref: string, openId: string | null): NavKindSection {
	const ranked = [...conversations].sort((a, b) => Number(b.unread > 0 && !b.muted) - Number(a.unread > 0 && !a.muted));
	return {
		id: "messages",
		label: "Messages",
		items: ranked.slice(0, MESSAGES_SHOWN).map((c) => {
			const unread = c.unread > 0 && !c.muted;
			return {
				id: `conversation:${c.id}`,
				title: labelOf(c),
				href: `${inboxHref}?c=${encodeURIComponent(c.id)}`,
				icon: c.kind === "channel" ? "hash" : "user",
				current: openId === c.id,
				count: unread ? c.unread : undefined,
				dot: unread ? "info" : undefined,
				detail: unread ? "unread" : undefined,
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
