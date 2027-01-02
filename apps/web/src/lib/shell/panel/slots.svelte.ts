/**
 * The chrome's slots (plan F39, F41): what a page or a mod adds to the top bar (`topbar.action`), the right panel
 * (`panel.tab`) and the status bar (`statusbar.item`). Whoever adds entries keeps the take-back `set` returns and
 * calls it when it goes; the chrome only draws what is there, in the order the sources came.
 */
import { getContext, setContext, untrack, type Snippet } from "svelte";
import type { IconName } from "@yard/shared/ui/icons.ts";

export type ChromeSlot = "topbar.action" | "panel.tab" | "statusbar.item" | "sidebar.section" | "sidebar.foot";

/** A button in the top bar, before Share. */
export interface TopbarAction {
	key: string;
	label: string;
	icon: IconName;
	onpress: () => void;
	pressed?: boolean;
}

/** A tab of the right panel, after Yard's own: its body is drawn by whoever added it. */
export interface PanelTab {
	key: string;
	label: string;
	icon?: IconName;
	body: Snippet;
}

/** An item on the status bar's right, before the help button. */
export interface StatusbarItem {
	key: string;
	label: string;
	icon?: IconName;
	tone?: "ok" | "warn" | "err";
	onpress?: () => void;
}

/** A row of a page's sidebar section (Pane's `.p-nav-item`): a link or a button, with a count or a status dot. */
export interface SidebarRow {
	key: string;
	label: string;
	icon?: IconName;
	href?: string;
	onpress?: () => void;
	/** A number on its right, or a short text ("2 running"). */
	count?: number | string;
	current?: boolean;
	/** A status dot (Pane's `p-status`) in place of the icon: a run going, a check failing. */
	status?: "ok" | "warn" | "danger" | "accent" | "run";
	/** A project's label hue (`p-pdot p-hue<n>`) in place of the icon. */
	hue?: number | null;
}

/** A group of the sidebar under the app's views (Pane's `.p-side-label` and `.p-nav`): "Agents on Shed", "Labels". */
export interface SidebarSection {
	key: string;
	label: string;
	rows: SidebarRow[];
}

export interface ChromeEntries {
	actions?: TopbarAction[];
	tabs?: PanelTab[];
	items?: StatusbarItem[];
	/** The app's own sidebar groups, after its views. */
	sections?: SidebarSection[];
	/**
	 * The app's own list (Chat's conversations, Docs' tree, the settings sections), drawn in the sidebar in place of the
	 * app's views: one column of navigation, never a second one beside it. Not for a phone, where the sidebar is a drawer.
	 */
	side?: Snippet | null;
	/** Rows at the sidebar's foot (`.p-side-foot`): "Open folder", "Sources and rules". */
	foot?: SidebarRow[];

	/** The git branch the page is on (a worktree, a repo), for the status bar. */
	branch?: string | null;
	/** The page's own name (a thread's, a run's), for a phone's top bar below an app's page; its object's title when unset. */
	title?: string | null;
}

type Entries = Required<Omit<ChromeEntries, "side" | "branch" | "title">> & { side: Snippet | null; branch: string | null; title: string | null };

export class ChromeSlots {
	#by = $state.raw<Record<string, Entries>>({});

	get actions(): TopbarAction[] {
		return Object.values(this.#by).flatMap((e) => e.actions);
	}

	get tabs(): PanelTab[] {
		return Object.values(this.#by).flatMap((e) => e.tabs);
	}

	get items(): StatusbarItem[] {
		return Object.values(this.#by).flatMap((e) => e.items);
	}

	get sections(): SidebarSection[] {
		return Object.values(this.#by).flatMap((e) => e.sections);
	}

	get foot(): SidebarRow[] {
		return Object.values(this.#by).flatMap((e) => e.foot);
	}

	/** The last source's own list for the sidebar. */
	get side(): Snippet | null {
		return (
			Object.values(this.#by)
				.map((e) => e.side)
				.findLast((s) => s !== null) ?? null
		);
	}

	/** The last source's branch. */
	get branch(): string | null {
		return (
			Object.values(this.#by)
				.map((e) => e.branch)
				.findLast((b) => b !== null) ?? null
		);
	}

	/** The last source's page title. */
	get title(): string | null {
		return (
			Object.values(this.#by)
				.map((e) => e.title)
				.findLast((t) => !!t) ?? null
		);
	}


	/** Puts `source`'s entries in, in place of what it gave before. Returns the take-back. */
	set(source: string, entries: ChromeEntries): () => void {
		const mine: Entries = { actions: entries.actions ?? [], tabs: entries.tabs ?? [], items: entries.items ?? [], sections: entries.sections ?? [], foot: entries.foot ?? [], side: entries.side ?? null, branch: entries.branch ?? null, title: entries.title ?? null };
		this.#by = { ...this.#by, [source]: mine };
		return () => {
			if (this.#by[source] !== mine) return;
			const { [source]: _gone, ...rest } = this.#by;
			this.#by = rest;
		};
	}
}

const KEY = Symbol("chrome-slots");

/** The org layout's slots, for its pages (`pageChrome`). */
export function setChromeSlots(slots: ChromeSlots): ChromeSlots {
	return setContext(KEY, slots);
}

export function getChromeSlots(): ChromeSlots | undefined {
	return getContext<ChromeSlots | undefined>(KEY);
}

/**
 * A page's part of the chrome (cross-screen gaps 1 and 2): its sidebar sections and foot, its status bar items ("1
 * test failing", "8 unread") and its head. Call it in a component's script; `entries` is read again when what it
 * reads changes, and the entries go when the component does. Outside the org layout (stories, tests) it does nothing.
 */
export function pageChrome(source: string, entries: () => ChromeEntries): void {
	const slots = getChromeSlots();
	if (!slots) return;
	$effect(() => {
		const next = entries();
		return untrack(() => slots.set(source, next));
	});
}
