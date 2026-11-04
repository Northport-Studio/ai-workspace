/* One conversation as a tab, and what it is doing. */
import type { IconName } from "../icons.ts";

export interface ChatTab {
	id: string;
	/** What the conversation is called for the person's own chats, otherwise the owner's name. */
	label: string;
	/** How the conversation started, for the tooltip of someone else's chat. */
	title?: string | null;
	/** Whose chat it is: the avatar's letters and colour. */
	owner: string;
	ownerId: string;
	mine: boolean;
	/** The agent is working in it. */
	running?: boolean;
	/** The agent runs as its own CLI in a terminal session: what is sent here is typed into it. */
	terminal?: boolean;
	/** Started from someone else's chat: whose. */
	from?: string | null;
	/** It can be closed: the person's own, with no agent working in it. */
	closable?: boolean;
	/** The agent stopped to ask something, or its turn failed: shown on the list and the rail. */
	attention?: "waiting" | "error" | null;
	/** Messages that came in since this tab last showed it. */
	unread?: number;
	/** When it was last active, as it is said: "2m ago". */
	when?: string;
	/** Shown instead of the owner's avatar: what the tab is (a project's, a prototype's chat). */
	icon?: IconName;
	/** The icon turns: something is being made. */
	spin?: boolean;
	/** A word after the label: the doc a chat is on when another is open. */
	badge?: string;
	/** A new answer came in that was not seen yet: a dot. */
	fresh?: boolean;
}

/** What a chat is doing, as a status: working, needs you, failed. Null when it is idle. */
export function chatTabState(tab: ChatTab): { label: string; tone: "info" | "warn" | "danger" } | null {
	if (tab.running) return { label: "Working", tone: "info" };
	if (tab.terminal) return { label: "In the terminal", tone: "info" };
	if (tab.attention === "waiting") return { label: "Needs you", tone: "warn" };
	if (tab.attention === "error") return { label: "Failed", tone: "danger" };
	return null;
}
