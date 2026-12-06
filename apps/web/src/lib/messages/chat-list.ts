/**
 * What the floating chat button lists (plan 8): the projects open in a pane, each with the pane it is in, then people
 * (direct messages) and groups (channels). A project's chat lives at the bottom of its pane, so a project row focuses
 * that pane, or opens the project as a pane; a person or a group opens as a chat box docked bottom right. Only what
 * this person can open is here: the conversations listed are theirs, the projects are the tabs they have open.
 * Also where those boxes go: side by side from the right, the ones with no room minimised to tabs.
 */
import type { ConversationDto } from "@yard/shared/contract";

export interface ChatListProject {
	/** The tab's key: `project:<slug>`. */
	key: string;
	slug: string;
	label: string;
	href: string;
	/** The pane it is in: its id and how the list names it ("Pane 2", "This pane"); null when only one pane is open. */
	pane: { id: string; label: string } | null;
}

export interface ChatListConversation {
	id: string;
	kind: "dm" | "channel";
	label: string;
	unread: number;
	muted: boolean;
}

export interface ChatList {
	projects: ChatListProject[];
	people: ChatListConversation[];
	groups: ChatListConversation[];
	/** What the button's count says: unread messages that are not muted. */
	unread: number;
}

interface TabLike {
	key: string;
	label: string;
	href: string;
}

interface PaneLike {
	id: string;
	tabs: string[];
}

export function chatList(input: { tabs: readonly TabLike[]; panes: readonly PaneLike[]; focused: string | null; conversations: readonly ConversationDto[] }): ChatList {
	const split = input.panes.length > 1;
	const projects: ChatListProject[] = input.tabs
		.filter((tab) => tab.key.startsWith("project:"))
		.map((tab) => {
			const at = input.panes.findIndex((pane) => pane.tabs.includes(tab.key));
			const pane = split && at >= 0 ? { id: input.panes[at]!.id, label: input.panes[at]!.id === input.focused ? "This pane" : `Pane ${at + 1}` } : null;
			return { key: tab.key, slug: tab.key.slice("project:".length), label: tab.label, href: tab.href, pane };
		});
	const rows = (kind: "dm" | "channel") =>
		input.conversations
			.filter((c) => c.kind === kind)
			.map((c) => ({ id: c.id, kind, label: kind === "channel" ? `#${c.name}` : c.name, unread: c.muted ? 0 : c.unread, muted: c.muted, at: c.lastMessageAt ?? c.createdAt }))
			// Unread first, then the latest.
			.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || b.at.localeCompare(a.at))
			.map(({ at: _, ...row }) => row);
	const people = rows("dm");
	const groups = rows("channel");
	const unread = [...people, ...groups].reduce((sum, row) => sum + row.unread, 0);
	return { projects, people, groups, unread };
}

/** A chat box's width and the gap between boxes, and the room kept at the right for the button. */
export const CHAT_BOX = { width: 320, gap: 8, button: 72, most: 4 } as const;

/**
 * Which open boxes are drawn and which are minimised to tabs, in a window `width` px wide: the newest first (at the
 * right), as many as fit, never more than four; a box minimised by hand stays a tab.
 */
export function placeBoxes(boxes: readonly { id: string; minimised: boolean }[], width: number): { shown: string[]; tabs: string[] } {
	const room = Math.max(0, Math.floor((width - CHAT_BOX.button + CHAT_BOX.gap) / (CHAT_BOX.width + CHAT_BOX.gap)));
	const fits = Math.min(room, CHAT_BOX.most);
	const shown: string[] = [];
	const tabs: string[] = [];
	for (const box of boxes) {
		if (!box.minimised && shown.length < fits) shown.push(box.id);
		else tabs.push(box.id);
	}
	return { shown, tabs };
}
