/**
 * The chrome's slots (plan F39, F41): what a page or a mod adds to the top bar (`topbar.action`), the right panel
 * (`panel.tab`) and the status bar (`statusbar.item`). Whoever adds entries keeps the take-back `set` returns and
 * calls it when it goes; the chrome only draws what is there, in the order the sources came.
 */
import type { Snippet } from "svelte";
import type { IconName } from "@yard/shared/ui/icons.ts";

export type ChromeSlot = "topbar.action" | "panel.tab" | "statusbar.item";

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

export interface ChromeEntries {
	actions?: TopbarAction[];
	tabs?: PanelTab[];
	items?: StatusbarItem[];
}

export class ChromeSlots {
	#by = $state.raw<Record<string, Required<ChromeEntries>>>({});

	get actions(): TopbarAction[] {
		return Object.values(this.#by).flatMap((e) => e.actions);
	}

	get tabs(): PanelTab[] {
		return Object.values(this.#by).flatMap((e) => e.tabs);
	}

	get items(): StatusbarItem[] {
		return Object.values(this.#by).flatMap((e) => e.items);
	}

	/** Puts `source`'s entries in, in place of what it gave before. Returns the take-back. */
	set(source: string, entries: ChromeEntries): () => void {
		const mine = { actions: entries.actions ?? [], tabs: entries.tabs ?? [], items: entries.items ?? [] };
		this.#by = { ...this.#by, [source]: mine };
		return () => {
			if (this.#by[source] !== mine) return;
			const { [source]: _gone, ...rest } = this.#by;
			this.#by = rest;
		};
	}
}
