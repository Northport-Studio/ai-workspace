/**
 * A project's chat, docked at the bottom of its pane under the work: how tall it is drawn, and its one line when it is
 * folded. Kept in this browser (`yard:project-chat`): the height as dragged and whether it is folded.
 */

/** Its lowest, its share of the pane when nothing was dragged, its highest share, and the folded line. */
export const CHAT_BOTTOM = { min: 160, share: 0.45, max: 0.8, folded: 40 } as const;

const KEY = "yard:project-chat";

export interface ChatDockState {
	/** As dragged, in px; null: its share of the pane. */
	height: number | null;
	folded: boolean;
}

/** How tall the docked chat is drawn in a body `body` px high: never under its lowest, never over 80 % of the body. */
export function dockHeight(body: number, chosen: number | null): number {
	if (body <= 0) return chosen ?? 320;
	const most = Math.max(CHAT_BOTTOM.min, Math.round(body * CHAT_BOTTOM.max));
	return Math.round(Math.min(Math.max(chosen ?? body * CHAT_BOTTOM.share, CHAT_BOTTOM.min), most));
}

/** What was kept, as far as it can be trusted. */
export function readChatDock(raw: string | null): ChatDockState {
	try {
		const value = JSON.parse(raw ?? "null") as { height?: unknown; folded?: unknown } | null;
		const height = typeof value?.height === "number" && Number.isFinite(value.height) && value.height >= CHAT_BOTTOM.min && value.height < 5000 ? Math.round(value.height) : null;
		return { height, folded: value?.folded === true };
	} catch {
		return { height: null, folded: false };
	}
}

export function loadChatDock(): ChatDockState {
	try {
		return readChatDock(localStorage.getItem(KEY));
	} catch {
		return { height: null, folded: false };
	}
}

export function saveChatDock(state: ChatDockState): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(state));
	} catch {
		// Storage off (a private window): it lasts as long as the page.
	}
}
