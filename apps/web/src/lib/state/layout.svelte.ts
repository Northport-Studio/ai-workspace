import { OVERLAY_BELOW, viewport } from "./viewport.svelte.ts";
import { DOC_PANEL, docPanelWidth } from "#lib/format/layout.ts";
export { DOC_PANEL, docPanelWidth } from "#lib/format/layout.ts";

export { OVERLAY_BELOW };
/** Under this width the page has no room for a column beside it: the chat is a sheet instead of a column. */
export const COMPACT_BELOW = 1150;

/** The chat beside a page: there, or put away to a button. */
export type ChatMode = "open" | "minimised";

export interface ChatSize {
	/** Its width as a column beside the page. */
	dockWidth?: number;
}

/** The chat as a column at the right of the page: what a new browser starts with, and how far its left edge is dragged. */
export const CHAT_DOCK = { width: 460, min: 320, max: 640 } as const;

/** The chat is a column beside the page: the window is wide enough for both. */
export const chatDocks = (windowWidth: number): boolean => windowWidth >= COMPACT_BELOW;

/** How wide the chat column is drawn: the chosen width or the default, never more than two fifths of the row it shares with the page. */
export function chatDockWidth(rowWidth: number, size: ChatSize = {}): number {
	const most = Math.max(CHAT_DOCK.min, Math.min(CHAT_DOCK.max, Math.floor(rowWidth * 0.4)));
	return Math.max(CHAT_DOCK.min, Math.min(size.dockWidth ?? CHAT_DOCK.width, most));
}

/** The floating chat box of a canvas: how far it keeps from the frame's edges, the toolbar row it stays under, its tallest. */
export const CHAT_FLOAT = { gap: 12, top: 48, height: 640, minHeight: 200 } as const;

/** How wide a canvas's floating chat box is drawn: as the column would be in this row, never wider than its frame less the gaps. */
export function chatFloatWidth(rowWidth: number, frameWidth: number, size: ChatSize = {}): number {
	const room = frameWidth > 0 ? frameWidth - 2 * CHAT_FLOAT.gap : CHAT_DOCK.max;
	return Math.max(0, Math.min(chatDockWidth(rowWidth, size), room));
}

/** How tall the floating box is drawn in a frame this tall: up to 640px, below the canvas's toolbar row. */
export function chatFloatHeight(frameHeight: number): number {
	const room = frameHeight > 0 ? frameHeight - CHAT_FLOAT.top - 2 * CHAT_FLOAT.gap : CHAT_FLOAT.height;
	return Math.max(Math.min(CHAT_FLOAT.minHeight, Math.max(0, frameHeight - 2 * CHAT_FLOAT.gap)), Math.min(CHAT_FLOAT.height, room));
}

/** The sidebar: what a new browser starts with, and how far its right edge is dragged. */
export const NAV_SIDEBAR = { width: 264, min: 200, max: 480 } as const;

/** How wide the sidebar is drawn: the chosen width or the default, never more than a third of the window (a row not measured yet limits nothing). */
export function navSidebarWidth(rowWidth: number, wanted: number | null = null): number {
	const most = rowWidth > 0 ? Math.max(NAV_SIDEBAR.min, Math.min(NAV_SIDEBAR.max, Math.floor(rowWidth / 3))) : NAV_SIDEBAR.max;
	return Math.max(NAV_SIDEBAR.min, Math.min(wanted ?? NAV_SIDEBAR.width, most));
}

/** What the panel under the work shows. */
export type PanelKind = "terminal" | "git";
/** The panel under the work: what a new browser starts with, and the least it is dragged to. */
export const BOTTOM_PANEL = { height: 280, min: 120 } as const;
/** The panel never takes the work's whole height: this much stays above it. */
const WORK_KEPT = 200;

/** One browser's frame. The keys it replaced are removed on load; what they held is ignored. The new shell (`#lib/shell/frame.svelte.ts`) reads it once to start from. */
export const FRAME_KEY = "yard:frame";
const KEY = FRAME_KEY;
const OLD_KEYS = ["yard:workspace-frame", "yard:workspace-layout", "yard:spec-pane-width"];
/** Per-workspace keys of the sidebar before this frame: `<prefix>:<workspace>`. */
const OLD_PREFIXES = ["yard:nav-tree", "yard:nav-hidden", "yard:nav-order", "yard:last-place"];

export interface BrowserFrame {
	sidebarOpen?: boolean;
	sidebarWidth?: number;
	docPanelWidth?: number;
	chatSize?: ChatSize;
	chatCollapsed?: boolean;
	docChatHidden?: boolean;
	panel?: PanelKind;
	panelHeight?: number;
}

function readFrame(): BrowserFrame {
	try {
		const value = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
		return value && typeof value === "object" ? (value as BrowserFrame) : {};
	} catch {
		return {};
	}
}

function dropOldKeys(): void {
	try {
		for (const key of OLD_KEYS) localStorage.removeItem(key);
		for (let i = localStorage.length - 1; i >= 0; i--) {
			const key = localStorage.key(i);
			if (key && OLD_PREFIXES.some((prefix) => key === prefix || key.startsWith(`${prefix}:`))) localStorage.removeItem(key);
		}
	} catch {
		// Storage is blocked: nothing to tidy.
	}
}

const number = (value: unknown, min: number, max: number): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : null);

/** What of the frame is open and how big it is: per browser, the same in every workspace. */
export class WorkspaceLayout {
	/** The sidebar beside the page; hidden with ⌘B. */
	sidebarOpen = $state(true);
	sidebarWidth = $state<number | null>(null);
	docPanelWidth = $state<number | null>(null);
	/** The chat where a page has one; `chatAsked` brings it up on a page that has none (a question asked from Home). */
	chat = $state<ChatMode>("open");
	chatAsked = $state(false);
	chatSize = $state<ChatSize>({});
	chatCollapsed = $state(false);
	docChatHidden = $state(false);
	/** The panel under the work, which pushes the chat and the work up. A phone shows it as a sheet, and only when asked. */
	panel = $state<PanelKind | null>(null);
	panelHeight = $state<number>(BOTTOM_PANEL.height);
	/** It was opened on this page, not put back from the last visit. */
	panelAsked = $state(false);
	/** A narrow window's sidebar is a drawer; never saved. */
	drawer = $state(false);

	#stopFollowing: (() => void) | null = null;

	constructor() {
		if (typeof window === "undefined") return;
		dropOldKeys();
		const frame = readFrame();
		if (typeof frame.sidebarOpen === "boolean") this.sidebarOpen = frame.sidebarOpen;
		this.sidebarWidth = number(frame.sidebarWidth, NAV_SIDEBAR.min, NAV_SIDEBAR.max);
		this.docPanelWidth = number(frame.docPanelWidth, DOC_PANEL.min, DOC_PANEL.max);
		const dock = number(frame.chatSize?.dockWidth, CHAT_DOCK.min, CHAT_DOCK.max);
		this.chatSize = dock === null ? {} : { dockWidth: dock };
		this.chatCollapsed = frame.chatCollapsed === true;
		this.docChatHidden = frame.docChatHidden === true;
		this.panelHeight = number(frame.panelHeight, BOTTOM_PANEL.min, 4000) ?? BOTTOM_PANEL.height;
		if (!viewport.phone && (frame.panel === "terminal" || frame.panel === "git")) this.panel = frame.panel;
		if (viewport.narrow) this.chat = "minimised";
		this.#stopFollowing = viewport.onNarrowChange((narrow) => {
			if (narrow) this.chat = "minimised";
			else {
				this.drawer = false;
				this.chat = "open";
			}
		});
	}

	#save(): void {
		try {
			localStorage.setItem(KEY, JSON.stringify({ sidebarOpen: this.sidebarOpen, ...(this.sidebarWidth === null ? {} : { sidebarWidth: this.sidebarWidth }), ...(this.docPanelWidth === null ? {} : { docPanelWidth: this.docPanelWidth }), ...(this.chatSize.dockWidth ? { chatSize: this.chatSize } : {}), ...(this.chatCollapsed ? { chatCollapsed: true } : {}), ...(this.docChatHidden ? { docChatHidden: true } : {}), ...(this.panel ? { panel: this.panel } : {}), ...(this.panelHeight === BOTTOM_PANEL.height ? {} : { panelHeight: this.panelHeight }) } satisfies BrowserFrame));
		} catch {
			// Storage is blocked: the choice holds for this page only.
		}
	}

	setSidebar(open: boolean): void {
		this.sidebarOpen = open;
		this.#save();
	}

	toggleSidebar(): void {
		this.setSidebar(!this.sidebarOpen);
	}

	resizeSidebar(width: number): void {
		this.sidebarWidth = number(width, NAV_SIDEBAR.min, NAV_SIDEBAR.max);
	}

	endSidebarResize(): void {
		this.#save();
	}

	resetSidebarWidth(): void {
		this.sidebarWidth = null;
		this.#save();
	}

	resizeDocPanel(width: number): void {
		this.docPanelWidth = number(width, DOC_PANEL.min, DOC_PANEL.max);
	}

	endDocPanelResize(): void {
		this.#save();
	}

	resetDocPanelWidth(): void {
		this.docPanelWidth = null;
		this.#save();
	}

	setChat(mode: ChatMode): void {
		this.chat = mode;
		this.chatAsked = mode === "open";
	}

	toggleChat(): void {
		this.setChat(this.chat === "minimised" ? "open" : "minimised");
	}

	setRightOpen(open: boolean): void {
		this.setChat(open ? "open" : "minimised");
	}

	setChatCollapsed(collapsed: boolean): void {
		this.chatCollapsed = collapsed;
		this.#save();
	}

	toggleChatCollapsed(): void {
		this.setChatCollapsed(!this.chatCollapsed);
	}

	setDocChat(open: boolean): void {
		this.docChatHidden = !open;
		this.#save();
	}

	toggleDocChat(): void {
		this.setDocChat(this.docChatHidden);
	}

	resizeChat(width: number): void {
		const dockWidth = number(width, CHAT_DOCK.min, CHAT_DOCK.max);
		this.chatSize = dockWidth === null ? {} : { dockWidth };
	}

	endChatResize(): void {
		this.#save();
	}

	resetChatSize(): void {
		this.chatSize = {};
		this.#save();
	}

	openPanel(kind: PanelKind): void {
		this.panel = kind;
		this.panelAsked = true;
		this.#save();
	}

	closePanel(): void {
		this.panel = null;
		this.#save();
	}

	togglePanel(kind: PanelKind): void {
		if (this.panel === kind) this.closePanel();
		else this.openPanel(kind);
	}

	resizePanel(height: number): void {
		const most = Math.max(BOTTOM_PANEL.min, (typeof window === "undefined" ? 1000 : window.innerHeight) - WORK_KEPT);
		this.panelHeight = Math.round(Math.min(most, Math.max(BOTTOM_PANEL.min, height)));
	}

	endPanelResize(): void {
		this.#save();
	}

	resetPanelHeight(): void {
		this.panelHeight = BOTTOM_PANEL.height;
		this.#save();
	}

	/** Stops following the window's size (the workspace closed). */
	dispose(): void {
		this.#stopFollowing?.();
		this.#stopFollowing = null;
	}
}
