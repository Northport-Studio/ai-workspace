/**
 * A project's chat, docked at the bottom of its pane under the work: how tall it is drawn, and its one line when it is
 * folded. Kept in this browser (`yard:project-chat`): the height as dragged and whether it is folded.
 */

/**
 * Its lowest, its share of the pane when nothing was dragged, its highest share, and the folded line. The lowest is
 * a chat you can read: its bar, its tabs and the box take about 250px, and the messages get the rest.
 */
export const CHAT_BOTTOM = { min: 360, share: 0.62, max: 0.85, folded: 40 } as const;

const KEY = "yard:project-chat";

export interface ChatDockState {
	/** As dragged, in px; null: its share of the pane. */
	height: number | null;
	folded: boolean;
}

/**
 * How tall the docked chat is drawn in a body `body` px high: never under its lowest, never over 85 % of the body. A
 * short pane (split four ways) gives it 85 % even when that is under its lowest: the work keeps a strip to click.
 */
export function dockHeight(body: number, chosen: number | null): number {
	if (body <= 0) return chosen ?? CHAT_BOTTOM.min;
	const most = Math.round(body * CHAT_BOTTOM.max);
	const least = Math.min(CHAT_BOTTOM.min, most);
	return Math.round(Math.min(Math.max(chosen ?? body * CHAT_BOTTOM.share, least), most));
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
