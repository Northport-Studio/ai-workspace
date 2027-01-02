/**
 * The right panel's system (plan F39): whether it is open, which tab, how wide, per app (kept by the frame in this
 * browser and the account), and the object the page shows (its properties, activity, siblings and chat). Ask is
 * always there; Chat, Inspector, Activity and Comments need an object; the `panel.tab` slot adds tabs after them.
 * Under 900px the panel is a sheet over the page, not a column. Made by the org layout; a page tells it its object
 * through `setObject` (the context's `getPanelState`).
 */
import { getContext, setContext, type Snippet } from "svelte";
import type { KeyValueRow } from "@yard/shared/ui";
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
import type { ShellFrame } from "../frame.svelte.ts";

import type { ChromeSlots } from "./slots.svelte.ts";

export const BASE_TABS = ["ask", "chat", "inspector", "activity", "comments"] as const;
export type BaseTab = (typeof BASE_TABS)[number];

export interface PanelTabRow {
	id: string;
	label: string;
	icon?: IconName;
}

const LABELS: Record<BaseTab, { label: string; icon: IconName }> = {
	ask: { label: "Ask", icon: "message-circle-question" },
	chat: { label: "Chat", icon: "message-square" },
	inspector: { label: "Inspector", icon: "sliders-horizontal" },
	activity: { label: "Activity", icon: "activity" },
	comments: { label: "Comments", icon: "at-sign" },
};

export interface ActivityEntry {
	id: string;
	who: string;
	text: string;
	at: string;
}

/** What the page is showing, as the panel tells of it. */
export interface PanelObject {
	/** The API id (comments are read by it). */
	id: string;
	kind: string;
	title: string;
	/** The reference Ask quotes (`item:ENG-12`). */
	ref?: string;
	href?: string;
	props?: KeyValueRow[];
	activity?: ActivityEntry[];
	siblings?: { label: string; href: string; current: boolean; hue?: number | null }[];
	/** The object's conversation (W's thread component), drawn in the Chat tab. */
	chat?: Snippet;
	/** Whether comments can be read for it (`/v1/objects/{id}/comments`). */
	comments?: boolean;
}

export interface PanelDeps {
	frame: ShellFrame;
	/** The app the page is in: each app keeps its own panel. */
	app: () => string | null;
	slots: ChromeSlots;
	/** Puts text in Ask's composer (`askAbout`). */
	draft?: (text: string) => void;
}

export class PanelState {
	object = $state.raw<PanelObject | null>(null);
	/** Bumped when Ask is asked for: the composer takes focus. */
	focusAsk = $state(0);
	/** The web menu bar (F41): null until chosen, then on in the desktop app's webview and off in a browser. */
	menuBarChoice = $state<boolean | null>(null);
	readonly #deps: PanelDeps;

	constructor(deps: PanelDeps) {
		this.#deps = deps;
	}

	get key(): string {
		return this.#deps.app() ?? "home";
	}

	get #saved() {
		return this.#deps.frame.rightPanel(this.key);
	}

	get open(): boolean {
		return this.#saved.open;
	}

	get width(): number {
		return this.#saved.width;
	}

	/** A sheet over the page under 900px (the frame's overlay and phone modes); a column beside it above. */
	get sheet(): boolean {
		const mode = this.#deps.frame.mode;
		return mode === "overlay" || mode === "phone";
	}

	get tabs(): PanelTabRow[] {
		const base: BaseTab[] = this.object ? [...BASE_TABS].filter((t) => t !== "comments" || this.object?.comments !== false) : ["ask"];
		return [...base.map((id) => ({ id, ...LABELS[id] })), ...this.#deps.slots.tabs.map((t) => ({ id: `slot:${t.key}`, label: t.label, icon: t.icon }))];
	}

	/** The tab shown: the one kept, while it is there; else Ask. */
	get tab(): string {
		const kept = this.#saved.tab;
		return kept && this.tabs.some((t) => t.id === kept) ? kept : "ask";
	}

	show(tab?: string): void {
		this.#deps.frame.setRightPanel(this.key, { open: true, ...(tab ? { tab } : {}) });
	}

	close(): void {
		this.#deps.frame.setRightPanel(this.key, { open: false });
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	select(tab: string): void {
		this.show(tab);
	}

	setWidth(px: number): void {
		this.#deps.frame.setRightPanel(this.key, { width: px });
	}

	/** Mod+J: Ask, with the composer focused; again on Ask, the panel goes. */
	ask(): void {
		if (this.open && this.tab === "ask") return this.close();
		this.show("ask");
		this.focusAsk += 1;
	}

	/** "Ask about this": Ask opens (it stays open when it is), its composer holding `text` and focused. */
	askAbout(text: string): void {
		this.#deps.draft?.(text);
		this.show("ask");
		this.focusAsk += 1;
	}

	/** Mod+.: the object's chat; without an object, Ask. */
	chatObject(): void {
		if (!this.object) return this.ask();
		if (this.open && this.tab === "chat") return this.close();
		this.show("chat");
	}

	/** Is the menu bar drawn: what was chosen, else on in the desktop app. */
	menuBar(desktop: boolean): boolean {
		return this.menuBarChoice ?? desktop;
	}

	toggleMenuBar(desktop: boolean): void {
		this.menuBarChoice = !this.menuBar(desktop);
	}

	/** The page's object, until the returned function is called (a later page's object stays). */
	setObject(object: PanelObject | null): () => void {
		this.object = object;
		return () => {
			if (this.object === object) this.object = null;
		};
	}

	/** Gives the registry's Ask, Chat and panel commands their handlers; the returned function takes them back. */
	install(registry: Pick<CommandRegistry, "provide" | "active">): () => void {
		const offs = [
			registry.provide("ask", () => this.ask()),
			registry.provide("chat.object", () => this.chatObject()),
			registry.provide("panel.toggle", () => this.toggle()),
			registry.provide("menubar.toggle", () => this.toggleMenuBar(registry.active("desktop"))),
		];
		return () => {
			for (const off of offs) off();
		};
	}
}

const KEY = Symbol("panel");
export const setPanelState = (panel: PanelState): PanelState => setContext(KEY, panel);
export const getPanelState = (): PanelState | undefined => getContext<PanelState | undefined>(KEY);
