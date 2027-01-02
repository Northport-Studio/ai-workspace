/**
 * The item page's tabs (sub-plan W 2.3, steps W9, W17, W18): `?tab=` picks one; More holds the rarer ones. A mod's
 * own tab (the `item.tab` slot) is `mod:<key>`. Pure, so the route, the page and the stories agree.
 */
import type { IconName } from "@yard/shared/ui";

export const ITEM_TABS = ["conversation", "details", "plan", "changes", "outputs", "preview", "terminals", "runs", "more"] as const;
export type ItemTab = (typeof ITEM_TABS)[number];

export const MORE_TABS = ["context", "files", "screens", "children", "crew", "mods"] as const;
export type MoreTab = (typeof MORE_TABS)[number];

export const TAB_LABELS: Record<ItemTab, { label: string; icon: IconName }> = {
	conversation: { label: "Chat", icon: "message-square" },
	details: { label: "Details", icon: "file-text" },
	plan: { label: "Plan", icon: "list-checks" },
	changes: { label: "Changes", icon: "git-compare" },
	outputs: { label: "Outputs", icon: "package" },
	preview: { label: "Preview", icon: "app-window" },
	terminals: { label: "Terminals", icon: "square-terminal" },
	runs: { label: "Runs", icon: "play" },
	more: { label: "More", icon: "ellipsis" },
};

export const MORE_LABELS: Record<MoreTab, { label: string; icon: IconName }> = {
	context: { label: "Context", icon: "layers" },
	files: { label: "Files", icon: "paperclip" },
	screens: { label: "Screens", icon: "image" },
	children: { label: "Children", icon: "list-tree" },
	crew: { label: "Crew", icon: "users" },
	mods: { label: "Mods", icon: "puzzle" },
};

/** What decides the tabs an item shows. */
export interface TabParts {
	/** The Preview feature is on (`shellParts(featuresOff).preview`). */
	preview?: boolean;
	/** It has a box: before that there is nothing to change, run or open a terminal in. */
	box?: boolean;
	/** The list's side view: the essentials; the rest is on the full page. */
	split?: boolean;
	/** It made something to look at. */
	outputs?: boolean;
	/** The tab shown, which always has its place. */
	current?: ItemTab;
}

const NEEDS_BOX: ReadonlySet<ItemTab> = new Set(["changes", "outputs", "preview", "terminals"]);

/** The tabs on the strip. Runs has an address but nothing to show yet, so it is not offered. */
export function shownTabs({ preview = true, box = true, split = false, outputs = false, current }: TabParts = {}): ItemTab[] {
	return ITEM_TABS.filter((tab) => {
		if (tab === "preview" && !preview) return false;
		if (tab === current || tab === "conversation" || tab === "details" || tab === "plan") return true;
		if (tab === "runs" || (!box && NEEDS_BOX.has(tab))) return false;
		return !split || tab === "changes" || (tab === "outputs" && outputs);
	});
}

/** The tab an address asks for: `?tab=changes`, a More tab (`?tab=context`), or a mod's (`?tab=mod:<key>`). */
export interface TabChoice {
	tab: ItemTab;
	more: MoreTab | null;
	mod: string | null;
}

export function tabOf(value: string | null | undefined): TabChoice {
	const v = (value ?? "").trim();
	if (v.startsWith("mod:") && v.length > 4) return { tab: "more", more: "mods", mod: v.slice(4) };
	if ((MORE_TABS as readonly string[]).includes(v)) return { tab: "more", more: v as MoreTab, mod: null };
	if ((ITEM_TABS as readonly string[]).includes(v)) return { tab: v as ItemTab, more: v === "more" ? "context" : null, mod: null };
	return { tab: "conversation", more: null, mod: null };
}

/** The `?tab=` value of a choice; the Conversation tab is the page's own address. */
export function tabValue(choice: TabChoice): string | null {
	if (choice.mod) return `mod:${choice.mod}`;
	if (choice.tab === "more") return choice.more ?? "more";
	return choice.tab === "conversation" ? null : choice.tab;
}

/**
 * The tabs a strip too narrow for them all leaves to its overflow menu (Pane's tabs overflow): the first ones that fit
 * in `room` (the strip's width less the menu's button) stay, the chosen tab always among them, and the rest go to the
 * menu in their order. Every tab fitting leaves none out. `widths` are the tabs' drawn widths, gaps included.
 */
export function overflowTabs(order: readonly string[], widths: ReadonlyMap<string, number>, width: number, button: number, current: string): string[] {
	const w = (v: string) => widths.get(v) ?? 0;
	if (order.reduce((sum, v) => sum + w(v), 0) <= width) return [];
	const room = width - button;
	let used = order.includes(current) ? w(current) : 0;
	const kept = new Set([current]);
	for (const v of order) {
		if (v === current) continue;
		if (used + w(v) > room) break;
		used += w(v);
		kept.add(v);
	}
	return order.filter((v) => !kept.has(v));
}
