const KEY = "horus:workspace-layout";

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 520;
export const PANEL_MIN = 120;
/** Under this width the sidebars lie over the canvas instead of squeezing it. */
export const OVERLAY_BELOW = 900;
const COMPACT_BELOW = 1150;

export type PanelKind = "terminal" | "git";

interface Stored {
	leftOpen: boolean;
	rightOpen: boolean;
	leftWidth: number;
	rightWidth: number;
	panel: PanelKind | null;
	panelHeight: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

function read(): Partial<Stored> | null {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as Partial<Stored>) : null;
	} catch {
		return null;
	}
}

/**
 * Which parts of the workspace frame are open and how big they are. Kept in
 * `localStorage`, so it is the same in every workspace on this browser.
 */
export class WorkspaceLayout {
	leftOpen = $state(true);
	rightOpen = $state(true);
	leftWidth = $state(250);
	rightWidth = $state(340);
	panel = $state<PanelKind | null>(null);
	panelHeight = $state(230);

	/** Width at the start of a drag; the handle reports the distance moved since then. */
	#origin = 0;

	constructor() {
		if (typeof window === "undefined") return;
		const width = window.innerWidth;
		const stored = read();
		if (stored) {
			if (typeof stored.leftWidth === "number") this.leftWidth = clamp(stored.leftWidth, SIDEBAR_MIN, SIDEBAR_MAX);
			if (typeof stored.rightWidth === "number") this.rightWidth = clamp(stored.rightWidth, SIDEBAR_MIN, SIDEBAR_MAX);
			if (typeof stored.panelHeight === "number") this.panelHeight = clamp(stored.panelHeight, PANEL_MIN, 2000);
			if (stored.panel === "terminal" || stored.panel === "git") this.panel = stored.panel;
			if (typeof stored.leftOpen === "boolean") this.leftOpen = stored.leftOpen;
			if (typeof stored.rightOpen === "boolean") this.rightOpen = stored.rightOpen;
		} else if (width < COMPACT_BELOW) {
			// First visit on a small window: the canvas gets the room.
			this.leftOpen = false;
			this.rightWidth = 300;
		}
		// Overlaid sidebars would hide the canvas, so a small window always starts with them closed.
		if (width < OVERLAY_BELOW) {
			this.leftOpen = false;
			this.rightOpen = false;
		}
	}

	#save(): void {
		// Open/closed is remembered from wide windows only: closing an overlay on a phone says nothing about the desktop.
		const wide = window.innerWidth >= OVERLAY_BELOW;
		const previous = read();
		const stored: Stored = {
			leftOpen: wide ? this.leftOpen : (previous?.leftOpen ?? true),
			rightOpen: wide ? this.rightOpen : (previous?.rightOpen ?? true),
			leftWidth: this.leftWidth,
			rightWidth: this.rightWidth,
			panel: this.panel,
			panelHeight: this.panelHeight,
		};
		try {
			localStorage.setItem(KEY, JSON.stringify(stored));
		} catch {
			// Storage is full or blocked: the layout just is not remembered.
		}
	}

	toggleLeft(): void {
		this.leftOpen = !this.leftOpen;
		// Two overlays do not fit on a small window.
		if (this.leftOpen && window.innerWidth < OVERLAY_BELOW) this.rightOpen = false;
		this.#save();
	}

	toggleRight(): void {
		this.setRightOpen(!this.rightOpen);
	}

	setRightOpen(open: boolean): void {
		this.rightOpen = open;
		if (open && window.innerWidth < OVERLAY_BELOW) this.leftOpen = false;
		this.#save();
	}

	startResize(part: "left" | "right" | "panel"): void {
		this.#origin = part === "left" ? this.leftWidth : part === "right" ? this.rightWidth : this.panelHeight;
	}

	/** `delta` is the distance dragged since `startResize`: right/down is positive. */
	resize(part: "left" | "right" | "panel", delta: number): void {
		if (part === "left") this.leftWidth = clamp(this.#origin + delta, SIDEBAR_MIN, SIDEBAR_MAX);
		else if (part === "right") this.rightWidth = clamp(this.#origin - delta, SIDEBAR_MIN, SIDEBAR_MAX);
		else this.panelHeight = clamp(this.#origin - delta, PANEL_MIN, Math.max(PANEL_MIN, window.innerHeight - 220));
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
