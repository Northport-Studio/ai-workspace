import type { Preferences } from "@yard/shared/contract";
import { preferences } from "./preferences.svelte.ts";

/** Where the layout was kept before it followed the account; read once so nobody loses theirs. */
const LEGACY_KEY = "yard:workspace-layout";

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 520;
export const PANEL_MIN = 120;
/** Under this width the sidebars lie over the canvas instead of squeezing it. */
export const OVERLAY_BELOW = 900;
const COMPACT_BELOW = 1150;

export type PanelKind = "terminal" | "git";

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

	constructor() {
		if (typeof window === "undefined") return;
		// The spec pane no longer sits beside the canvas, so its width is not kept any more.
		try {
			localStorage.removeItem("yard:spec-pane-width");
		} catch {
			// Storage is blocked: nothing to tidy.
		}
		const width = window.innerWidth;
		const stored = read();
		if (stored) {
			this.#apply(stored);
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
		// The account's copy arrives a moment later; it wins unless the layout was changed meanwhile.
		preferences.onLoad((value) => {
			if (!this.#touched && value.layout) this.#apply(value.layout);
		});
		void preferences.load();
	}

	#touched = false;

	#apply(stored: Stored): void {
		if (typeof stored.leftWidth === "number") this.leftWidth = clamp(stored.leftWidth, SIDEBAR_MIN, SIDEBAR_MAX);
		if (typeof stored.rightWidth === "number") this.rightWidth = clamp(stored.rightWidth, SIDEBAR_MIN, SIDEBAR_MAX);
		if (typeof stored.panelHeight === "number") this.panelHeight = clamp(stored.panelHeight, PANEL_MIN, 2000);
		if (stored.panel === "terminal" || stored.panel === "git" || stored.panel === null) this.panel = stored.panel;
		if (typeof stored.leftPinned === "boolean") this.leftPinned = stored.leftPinned;
		if (typeof stored.rightPinned === "boolean") this.rightPinned = stored.rightPinned;
		// Overlaid sidebars would hide the canvas, so a small window keeps them closed.
		if (window.innerWidth < OVERLAY_BELOW) return;
		if (typeof stored.leftOpen === "boolean") this.leftOpen = stored.leftOpen;
		if (typeof stored.rightOpen === "boolean") this.rightOpen = stored.rightOpen;
	}

	#save(): void {
		this.#touched = true;
		// Open/closed is remembered from wide windows only: closing an overlay on a phone says nothing about the desktop.
		const wide = window.innerWidth >= OVERLAY_BELOW;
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
		return !pinned && typeof window !== "undefined" && window.innerWidth >= OVERLAY_BELOW;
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
		if (this.leftOpen && window.innerWidth < OVERLAY_BELOW) this.rightOpen = false;
		this.#save();
	}

	toggleRight(): void {
		this.setRightOpen(this.floats("right") ? !this.rightPeek : !this.rightOpen);
	}

	setRightOpen(open: boolean): void {
		if (this.floats("right")) return this.peek("right", open);
		this.rightOpen = open;
		if (open && window.innerWidth < OVERLAY_BELOW) this.leftOpen = false;
		this.#save();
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
