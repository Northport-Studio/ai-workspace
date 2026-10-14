import type { Preferences } from "@yard/shared/contract";
import { preferences } from "./preferences.svelte.ts";
import { OVERLAY_BELOW, viewport } from "./viewport.svelte.ts";

/** Where the layout was kept before it followed the account; read once so nobody loses theirs. */
const LEGACY_KEY = "yard:workspace-layout";

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 520;
export const PANEL_MIN = 120;
export { OVERLAY_BELOW };
/** Under this width the page has no room for a column beside it: the chat floats over the page instead of docking. */
export const COMPACT_BELOW = 1150;

export type PanelKind = "terminal" | "git";

/**
 * The chat, docked on the bottom bar: a panel standing on the bottom edge, the same panel from just under the
 * toolbar row to the bottom edge, or put away, with only the chat button in the bar.
 */
export type ChatMode = "open" | "expanded" | "minimised";

/**
 * The docked chat panel's size (px): what a new browser starts with, open and expanded, and the smallest it is
 * resized to by hand. It stays anchored at the bottom right; it is never moved.
 */
export const CHAT_PANEL = { open: { width: 440, height: 480 }, expanded: { width: 640 }, min: { width: 320, height: 320 }, margin: 8 } as const;

/** The size the person dragged the chat panel to; a part left out keeps its default. */
export interface ChatSize {
	width?: number;
	height?: number;
	expandedWidth?: number;
	/** Its width as a column beside the page (a window of `COMPACT_BELOW` and wider). */
	dockWidth?: number;
}

/** The chat as a column at the right of the page: what a new browser starts with, and how far its left edge is dragged. */
export const CHAT_DOCK = { width: 360, min: 320, max: 640 } as const;

/** The chat is a column beside the page, not a panel over it: the window is wide enough for both. */
export const chatDocks = (windowWidth: number): boolean => windowWidth >= COMPACT_BELOW;

/** How wide the docked chat column is drawn: the chosen width or the default, never more than two fifths of the row it shares with the page. */
export function chatDockWidth(rowWidth: number, size: ChatSize = {}): number {
	const most = Math.max(CHAT_DOCK.min, Math.min(CHAT_DOCK.max, Math.floor(rowWidth * 0.4)));
	return Math.max(CHAT_DOCK.min, Math.min(size.dockWidth ?? CHAT_DOCK.width, most));
}

/**
 * How wide the chat panel is drawn in a mode: the chosen width or the default, expanded never narrower than open,
 * and never wider than the view leaves room for. The choice itself is kept, so a small window does not lose it.
 */
export function chatWidth(mode: ChatMode, viewWidth: number, size: ChatSize = {}): number {
	const open = Math.max(CHAT_PANEL.min.width, size.width ?? CHAT_PANEL.open.width);
	const wanted = mode === "expanded" ? Math.max(open, size.expandedWidth ?? CHAT_PANEL.expanded.width) : open;
	return Math.max(0, Math.min(wanted, viewWidth - 2 * CHAT_PANEL.margin));
}

/** How much of the right edge of the view the chat panel takes in a mode (its width and margin), 0 while it is minimised. */
export function chatCover(mode: ChatMode, viewWidth: number, size: ChatSize = {}): number {
	if (mode === "minimised" || viewWidth <= 0) return 0;
	return chatWidth(mode, viewWidth, size) + 2 * CHAT_PANEL.margin;
}

/** The left sidebar beside the page: what a new browser starts with, and how far its right edge is dragged. */
export const NAV_SIDEBAR = { width: 232, min: 200, max: 480 } as const;

/** How wide the left sidebar is drawn: the chosen width or the default, never more than a third of the row it shares with the page (a row not measured yet limits nothing). */
export function navSidebarWidth(rowWidth: number, wanted: number | null = null): number {
	const most = rowWidth > 0 ? Math.max(NAV_SIDEBAR.min, Math.min(NAV_SIDEBAR.max, Math.floor(rowWidth / 3))) : NAV_SIDEBAR.max;
	return Math.max(NAV_SIDEBAR.min, Math.min(wanted ?? NAV_SIDEBAR.width, most));
}

/** The panel at the right of a board (the doc's chats and the files opened beside them): its default widths, and how far its left edge is dragged. */
export const DOC_PANEL = { width: 420, file: 460, min: 320, max: 960 } as const;

/** The workspace's Files panel, between the sidebar and the page. */
export const FILES_PANEL = 288;

/** How wide the board's right panel is drawn: the chosen width or the default for what it shows, never more than three fifths of the board (a board not measured yet limits it to the default's 40%). */
export function docPanelWidth(rowWidth: number, wanted: number | null = null, file = false): number {
	const most = rowWidth > 0 ? Math.max(DOC_PANEL.min, Math.min(DOC_PANEL.max, Math.floor(rowWidth * 0.6))) : DOC_PANEL.max;
	return Math.max(DOC_PANEL.min, Math.min(wanted ?? (file ? DOC_PANEL.file : DOC_PANEL.width), most));
}

/** A stored chat size, as far as it can be trusted: finite numbers, whole pixels, at least the minimum. */
function readChatSize(stored: unknown): ChatSize {
	if (!stored || typeof stored !== "object") return {};
	const from = stored as Record<string, unknown>;
	const size: ChatSize = {};
	const part = (key: keyof ChatSize, min: number) => {
		const value = from[key];
		if (typeof value === "number" && Number.isFinite(value)) size[key] = Math.max(min, Math.round(value));
	};
	part("width", CHAT_PANEL.min.width);
	part("height", CHAT_PANEL.min.height);
	part("expandedWidth", CHAT_PANEL.min.width);
	part("dockWidth", CHAT_DOCK.min);
	return size;
}

const BROWSER_KEY = "yard:workspace-frame";

interface BrowserFrame {
	/** The left sidebar (Workspace and the projects): open, or collapsed to its rail. One setting for every page. */
	sidebarOpen?: boolean;
	/** The left sidebar's width when it was resized by hand. */
	sidebarWidth?: number;
	/** The board's right panel's width when it was resized by hand. */
	docPanelWidth?: number;
	/** Before `sidebarOpen`: one choice per place (`board`, `files`, `project`). Read once, never written. */
	projects?: Partial<Record<string, boolean>>;
	chat?: ChatMode;
	/** The chat panel's size when it was resized by hand. */
	chatSize?: ChatSize;
	/** The docked chat column collapsed to its rail of chats. */
	chatCollapsed?: boolean;
	/** The workspace's Files panel is open beside the sidebar. */
	filesOpen?: boolean;
	/** A doc's chat column is hidden (⌘.). */
	docChatHidden?: boolean;
}

function readFrame(): BrowserFrame {
	try {
		return JSON.parse(localStorage.getItem(BROWSER_KEY) ?? "{}") as BrowserFrame;
	} catch {
		return {};
	}
}

type Stored = NonNullable<Preferences["layout"]>;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

function read(): Stored | null {
	if (preferences.value.layout) return preferences.value.layout;
	try {
		const raw = localStorage.getItem(LEGACY_KEY);
		return raw ? (JSON.parse(raw) as Stored) : null;
	} catch {
		return null;
	}
}

/**
 * Which parts of the workspace frame are open, pinned and how big they are.
 * An appearance preference of the account (`preferences`), so it is the same
 * in every workspace and on every browser the person signs in on.
 */
export class WorkspaceLayout {
	leftOpen = $state(true);
	rightOpen = $state(true);
	leftWidth = $state(250);
	rightWidth = $state(340);
	panel = $state<PanelKind | null>(null);
	panelHeight = $state(230);
	/** Docked next to the canvas, as opposed to floating over it and hiding when the pointer leaves. */
	leftPinned = $state(true);
	rightPinned = $state(true);
	/** An unpinned sidebar shown over the canvas for now (hover, its button); never saved. */
	leftPeek = $state(false);
	rightPeek = $state(false);

	/** Width at the start of a drag; the handle reports the distance moved since then. */
	#origin = 0;

	// ── Kept per browser, not on the account (the preferences schema is closed) ──
	/**
	 * The left sidebar (Workspace and the projects), the same on the board, the files and a project: open, or its rail.
	 * A new browser starts with the rail, so the board keeps its room.
	 */
	sidebarOpen = $state(false);
	/** The width the left sidebar was dragged to, as asked for: what is drawn is fitted to the window (`navSidebarWidth`). Null: the default. */
	sidebarWidth = $state<number | null>(null);
	/** The width the board's right panel was dragged to, as asked for: what is drawn is fitted to the board (`docPanelWidth`). Null: the default. */
	docPanelWidth = $state<number | null>(null);
	/** The chat starts open; minimised to the chat button in the bottom bar when asked. */
	chat = $state<ChatMode>("open");
	/** The size the chat panel was dragged to, as asked for: what is drawn is fitted to the window (`chatWidth`). Empty: the defaults. */
	chatSize = $state<ChatSize>({});
	/** The docked chat column (a wide window) collapsed to its rail of chats, as the left sidebar collapses. */
	chatCollapsed = $state(false);
	/** The workspace's Files panel is open beside the sidebar (kept for every page). */
	filesOpen = $state(false);
	/** A doc's chat column is hidden (⌘. or its button); "Chat N" in the doc's header brings it back. Kept for every doc. */
	docChatHidden = $state(false);
	/** On a narrow window the projects are a drawer from the top bar instead of a panel or its rail; never saved. */
	drawer = $state(false);

	#saveFrame(): void {
		try {
			localStorage.setItem(BROWSER_KEY, JSON.stringify({ sidebarOpen: this.sidebarOpen, ...(this.sidebarWidth === null ? {} : { sidebarWidth: this.sidebarWidth }), ...(this.docPanelWidth === null ? {} : { docPanelWidth: this.docPanelWidth }), chat: this.chat, ...(Object.keys(this.chatSize).length ? { chatSize: this.chatSize } : {}), ...(this.chatCollapsed ? { chatCollapsed: true } : {}), ...(this.filesOpen ? { filesOpen: true } : {}), ...(this.docChatHidden ? { docChatHidden: true } : {}) } satisfies BrowserFrame));
		} catch {
			// Storage is blocked: the choice holds for this page only.
		}
	}

	setSidebar(open: boolean): void {
		this.sidebarOpen = open;
		this.#saveFrame();
	}

	toggleSidebar(): void {
		this.setSidebar(!this.sidebarOpen);
	}

	/** The left sidebar is being dragged to a width (whole pixels, within its bounds); `endSidebarResize` keeps it. */
	resizeSidebar(width: number): void {
		this.sidebarWidth = clamp(width, NAV_SIDEBAR.min, NAV_SIDEBAR.max);
	}

	endSidebarResize(): void {
		this.#saveFrame();
	}

	/** Back to the default width. */
	resetSidebarWidth(): void {
		this.sidebarWidth = null;
		this.#saveFrame();
	}

	/** The board's right panel is being dragged to a width (whole pixels, within its bounds); `endDocPanelResize` keeps it. */
	resizeDocPanel(width: number): void {
		this.docPanelWidth = clamp(width, DOC_PANEL.min, DOC_PANEL.max);
	}

	endDocPanelResize(): void {
		this.#saveFrame();
	}

	/** Back to the default width. */
	resetDocPanelWidth(): void {
		this.docPanelWidth = null;
		this.#saveFrame();
	}

	setChat(mode: ChatMode): void {
		this.chat = mode;
		this.#saveFrame();
	}

	toggleChat(): void {
		this.setChat(this.chat === "minimised" ? "open" : "minimised");
	}

	/** The docked chat column collapsed to its rail, or open again. */
	setChatCollapsed(collapsed: boolean): void {
		this.chatCollapsed = collapsed;
		this.#saveFrame();
	}

	setFiles(open: boolean): void {
		this.filesOpen = open;
		this.#saveFrame();
	}

	toggleFiles(): void {
		this.setFiles(!this.filesOpen);
	}

	setDocChat(open: boolean): void {
		this.docChatHidden = !open;
		this.#saveFrame();
	}

	toggleDocChat(): void {
		this.setDocChat(this.docChatHidden);
	}

	toggleChatCollapsed(): void {
		this.setChatCollapsed(!this.chatCollapsed);
	}

	/** Expanded (wider, from under the toolbar row) and back to open. */
	toggleChatExpanded(): void {
		this.setChat(this.chat === "expanded" ? "open" : "expanded");
	}

	/** The chat panel is being dragged to a size (whole pixels, at least the minimum); `endChatResize` keeps it. */
	resizeChat(part: keyof ChatSize, size: number): void {
		const min = part === "height" ? CHAT_PANEL.min.height : part === "dockWidth" ? CHAT_DOCK.min : CHAT_PANEL.min.width;
		this.chatSize = { ...this.chatSize, [part]: Math.max(min, Math.round(size)) };
	}

	endChatResize(): void {
		this.#saveFrame();
	}

	/** Back to the default size, open and expanded. */
	resetChatSize(): void {
		this.chatSize = {};
		this.#saveFrame();
	}

	constructor() {
		if (typeof window === "undefined") return;
		// The spec pane no longer sits beside the canvas, so its width is not kept any more.
		try {
			localStorage.removeItem("yard:spec-pane-width");
		} catch {
			// Storage is blocked: nothing to tidy.
		}
		const frame = readFrame();
		if (typeof frame.sidebarOpen === "boolean") this.sidebarOpen = frame.sidebarOpen;
		// Kept per place before: open if it was open anywhere.
		else if (frame.projects) this.sidebarOpen = Object.values(frame.projects).some((open) => open === true);
		if (typeof frame.sidebarWidth === "number" && Number.isFinite(frame.sidebarWidth)) this.sidebarWidth = clamp(frame.sidebarWidth, NAV_SIDEBAR.min, NAV_SIDEBAR.max);
		if (typeof frame.docPanelWidth === "number" && Number.isFinite(frame.docPanelWidth)) this.docPanelWidth = clamp(frame.docPanelWidth, DOC_PANEL.min, DOC_PANEL.max);
		if (frame.chat === "open" || frame.chat === "expanded" || frame.chat === "minimised") this.chat = frame.chat;
		this.chatSize = readChatSize(frame.chatSize);
		this.chatCollapsed = frame.chatCollapsed === true;
		this.filesOpen = frame.filesOpen === true;
		this.docChatHidden = frame.docChatHidden === true;
		const width = viewport.width;
		const stored = read();
		if (stored) {
			this.#apply(stored);
		} else if (width < COMPACT_BELOW) {
			// First visit on a small window: the canvas gets the room.
			this.leftOpen = false;
			this.rightWidth = 300;
		}
		// Overlaid sidebars would hide the canvas, so a small window always starts with them closed.
		if (viewport.narrow) this.#narrowed(true);
		// Rotating a phone or resizing the window re-applies the layout: overlays close when it becomes narrow, the saved layout comes back when it becomes wide.
		this.#stopFollowing = viewport.onNarrowChange((narrow) => (narrow ? this.#narrowed(true) : this.#widened()));
		// The account's copy arrives a moment later; it wins unless the layout was changed meanwhile.
		preferences.onLoad((value) => {
			if (!this.#touched && value.layout) this.#apply(value.layout);
		});
		void preferences.load();
	}

	#touched = false;
	#stopFollowing: (() => void) | null = null;
	/** Where the projects panel and the chat were before the window became narrow, to give them back when it widens. */
	#wide: { sidebarOpen: boolean; chat: ChatMode } | null = null;

	/** The window became (or starts) narrow: overlays would hide the page, so they close and the chat minimises. */
	#narrowed(remember = false): void {
		if (remember) this.#wide = { sidebarOpen: this.sidebarOpen, chat: this.chat };
		this.leftOpen = false;
		this.rightOpen = false;
		this.leftPeek = false;
		this.rightPeek = false;
		this.sidebarOpen = false;
		this.chat = "minimised";
	}

	/** The window became wide again: the saved layout comes back. */
	#widened(): void {
		this.drawer = false;
		const frame = readFrame();
		this.sidebarOpen = this.#wide?.sidebarOpen ?? frame.sidebarOpen === true;
		this.chat = this.#wide?.chat ?? (frame.chat === "minimised" || frame.chat === "expanded" ? frame.chat : "open");
		this.#wide = null;
		const stored = read();
		if (stored) this.#apply(stored);
		else {
			this.leftOpen = true;
			this.rightOpen = true;
		}
	}

	/** Stops following the window's size (the workspace closed). */
	dispose(): void {
		this.#stopFollowing?.();
		this.#stopFollowing = null;
	}

	#apply(stored: Stored): void {
		if (typeof stored.leftWidth === "number") this.leftWidth = clamp(stored.leftWidth, SIDEBAR_MIN, SIDEBAR_MAX);
		if (typeof stored.rightWidth === "number") this.rightWidth = clamp(stored.rightWidth, SIDEBAR_MIN, SIDEBAR_MAX);
		if (typeof stored.panelHeight === "number") this.panelHeight = clamp(stored.panelHeight, PANEL_MIN, 2000);
		if (stored.panel === "terminal" || stored.panel === "git" || stored.panel === null) this.panel = stored.panel;
		if (typeof stored.leftPinned === "boolean") this.leftPinned = stored.leftPinned;
		if (typeof stored.rightPinned === "boolean") this.rightPinned = stored.rightPinned;
		// Overlaid sidebars would hide the canvas, so a small window keeps them closed.
		if (viewport.narrow) return;
		if (typeof stored.leftOpen === "boolean") this.leftOpen = stored.leftOpen;
		if (typeof stored.rightOpen === "boolean") this.rightOpen = stored.rightOpen;
	}

	#save(): void {
		this.#touched = true;
		// Open/closed is remembered from wide windows only: closing an overlay on a phone says nothing about the desktop.
		const wide = !viewport.narrow;
		preferences.update({
			layout: {
				...(wide ? { leftOpen: this.leftOpen, rightOpen: this.rightOpen } : {}),
				leftPinned: this.leftPinned,
				rightPinned: this.rightPinned,
				leftWidth: this.leftWidth,
				rightWidth: this.rightWidth,
				panel: this.panel,
				panelHeight: this.panelHeight,
			},
		});
	}

	/** Pins a sidebar next to the canvas, or lets it float over it. Pinning shows it docked; unpinning gives the canvas the room. */
	togglePin(side: "left" | "right"): void {
		if (side === "left") {
			this.leftPinned = !this.leftPinned;
			if (this.leftPinned) this.leftOpen = true;
			this.leftPeek = false;
		} else {
			this.rightPinned = !this.rightPinned;
			if (this.rightPinned) this.rightOpen = true;
			this.rightPeek = false;
		}
		this.#save();
	}

	/** Whether the sidebar floats over the canvas instead of docking: unpinned, on a window wide enough to dock at all. */
	floats(side: "left" | "right"): boolean {
		const pinned = side === "left" ? this.leftPinned : this.rightPinned;
		return !pinned && !viewport.narrow;
	}

	/** Shows or hides an unpinned sidebar over the canvas. */
	peek(side: "left" | "right", on: boolean): void {
		if (side === "left") this.leftPeek = on;
		else this.rightPeek = on;
	}

	toggleLeft(): void {
		if (this.floats("left")) return this.peek("left", !this.leftPeek);
		this.leftOpen = !this.leftOpen;
		// Two overlays do not fit on a small window.
		if (this.leftOpen && viewport.narrow) this.rightOpen = false;
		this.#save();
	}

	toggleRight(): void {
		this.setRightOpen(this.floats("right") ? !this.rightPeek : !this.rightOpen);
	}

	/** Opens the chat panel, or minimises it to the bar's chat button (what "show the chat" means since the chat is docked). */
	setRightOpen(open: boolean): void {
		this.setChat(open ? "open" : "minimised");
	}

	startResize(part: "left" | "right" | "panel"): void {
		this.#origin = part === "left" ? this.leftWidth : part === "right" ? this.rightWidth : this.panelHeight;
	}

	/** `delta` is the distance dragged since `startResize`: right/down is positive. */
	resize(part: "left" | "right" | "panel", delta: number): void {
		// Whole pixels: the account copy takes integers, and a pointer on a high-density screen moves by fractions.
		delta = Math.round(delta);
		if (part === "left") this.leftWidth = clamp(this.#origin + delta, SIDEBAR_MIN, SIDEBAR_MAX);
		else if (part === "right") this.rightWidth = clamp(this.#origin - delta, SIDEBAR_MIN, SIDEBAR_MAX);
		else this.panelHeight = clamp(this.#origin - delta, PANEL_MIN, Math.max(PANEL_MIN, viewport.height - 220));
	}

	endResize(): void {
		this.#save();
	}

	openPanel(panel: PanelKind): void {
		this.panel = panel;
		this.#save();
	}

	togglePanel(panel: PanelKind): void {
		this.panel = this.panel === panel ? null : panel;
		this.#save();
	}

	closePanel(): void {
		this.panel = null;
		this.#save();
	}
}
