import type { Preferences } from "@yard/shared/contract";
import { preferences } from "./preferences.svelte.ts";
import { OVERLAY_BELOW, viewport } from "./viewport.svelte.ts";

/** Where the layout was kept before it followed the account; read once so nobody loses theirs. */
const LEGACY_KEY = "yard:workspace-layout";

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 520;
export const PANEL_MIN = 120;
export { OVERLAY_BELOW };
const COMPACT_BELOW = 1150;

export type PanelKind = "terminal" | "git";

/** The floating chat: the window, the window at the full height of the view (its width kept), or the bar it minimises to. */
export type ChatMode = "open" | "expanded" | "minimised";
/** The chat window's place and size, from the bottom right of the view (px). */
export interface ChatRect {
	right: number;
	bottom: number;
	width: number;
	height: number;
}

const BROWSER_KEY = "yard:workspace-frame";
/** Low enough at 1440×900 that the toolbars at the top of a view (a project's Files and Git, the board) stay clear. */
export const CHAT_DEFAULT: ChatRect = { right: 16, bottom: 56, width: 380, height: 440 };
export const CHAT_MIN = { width: 320, height: 320 };

interface BrowserFrame {
	/** The left sidebar (boards and projects): open, or collapsed to its rail. One setting for every page. */
	sidebarOpen?: boolean;
	/** Before `sidebarOpen`: one choice per place (`board`, `files`, `project`). Read once, never written. */
	projects?: Partial<Record<string, boolean>>;
	chat?: ChatMode;
	chatRect?: ChatRect;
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
	 * The left sidebar (boards and projects), the same on the board, the files and a project: open, or its rail.
	 * A new browser starts with the rail, so the board keeps its room.
	 */
	sidebarOpen = $state(false);
	/** The chat starts open; minimised to its bar when asked. */
	chat = $state<ChatMode>("open");
	chatRect = $state<ChatRect>({ ...CHAT_DEFAULT });
	/** On a narrow window the projects are a drawer from the top bar instead of a panel or its rail; never saved. */
	drawer = $state(false);

	#saveFrame(): void {
		try {
			localStorage.setItem(BROWSER_KEY, JSON.stringify({ sidebarOpen: this.sidebarOpen, chat: this.chat, chatRect: this.chatRect } satisfies BrowserFrame));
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

	setChat(mode: ChatMode): void {
		this.chat = mode;
		this.#saveFrame();
	}

	toggleChat(): void {
		this.setChat(this.chat === "minimised" ? "open" : "minimised");
	}

	/** Full height and back to the size it had (`chatRect` is kept while expanded). */
	toggleChatExpanded(): void {
		this.setChat(this.chat === "expanded" ? "open" : "expanded");
	}

	/** Moves or resizes the chat window; `bounds` is the view it floats over, so it never leaves it. */
	setChatRect(rect: ChatRect, bounds?: { width: number; height: number }): void {
		const width = clamp(rect.width, CHAT_MIN.width, bounds ? Math.max(CHAT_MIN.width, bounds.width - 16) : 900);
		const right = clamp(rect.right, 0, bounds ? Math.max(0, bounds.width - width) : 2000);
		const bottom = clamp(rect.bottom, 0, bounds ? Math.max(0, bounds.height - 48) : 2000);
		// The same room the window takes on screen (`ChatWindow`): up to 8px under the top of the view.
		const height = clamp(rect.height, CHAT_MIN.height, bounds ? Math.max(CHAT_MIN.height, bounds.height - bottom - 8) : 1200);
		this.chatRect = { right, bottom, width, height };
	}

	saveChatRect(): void {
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
		if (frame.chat === "open" || frame.chat === "expanded" || frame.chat === "minimised") this.chat = frame.chat;
		if (frame.chatRect && typeof frame.chatRect.width === "number") this.chatRect = { ...CHAT_DEFAULT, ...frame.chatRect };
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

	/** Opens the chat window, or minimises it to its bar (what "show the chat" means since the chat floats). */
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
