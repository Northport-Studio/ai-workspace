/**
 * A project's chat, a column at the right of its page beside the header and the work: whether it is folded to a
 * slim rail. Kept in this browser (`yard:project-chat`). Its width is `ProjectPage.chatWidth`.
 */

/** The folded rail's width, in px. */
export const CHAT_RAIL = 44;

const KEY = "yard:project-chat";

export interface ChatDockState {
	folded: boolean;
}

/** What was kept, as far as it can be trusted. */
export function readChatDock(raw: string | null): ChatDockState {
	try {
		const value = JSON.parse(raw ?? "null") as { folded?: unknown } | null;
		return { folded: value?.folded === true };
	} catch {
		return { folded: false };
	}
}

export function loadChatDock(): ChatDockState {
	try {
		return readChatDock(localStorage.getItem(KEY));
	} catch {
		return { folded: false };
	}
}

export function saveChatDock(state: ChatDockState): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(state));
	} catch {
		// Storage off (a private window): it lasts as long as the page.
	}
}
