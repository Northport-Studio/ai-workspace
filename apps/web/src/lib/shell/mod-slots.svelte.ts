/**
 * The shell's mod slots (plans F38, F47): what mods add to the frame.
 *
 * - `rail.app`: an app button on the rail (after Yard's own).
 * - `sidebar.section`: a section of the sidebar (after Saved views).
 * - `topbar.action`: a button in the top bar; `statusbar.item`: an item in the status bar; `panel.tab`: a tab of the
 *   right panel. Each is a mod's view of that slot (`view`, its registry key) or a link (`href`).
 * - `phone.more`: a row of the phone's More sheet (a nav row marked `phone: true`).
 *
 * The three chrome slots come from the mods' views (`viewEntries`, O34): the shell hands them to `ChromeSlots`
 * through `chromeEntries`, and draws a view's tab with `ViewSlot`.
 *
 * A mod's rows come from `mod.json`'s `nav` (`#lib/workspace/mod-nav.ts`): rows placed `top` go on the rail, the rest
 * in the mod's sidebar section, and those marked `phone` in the More sheet too. Whoever knows a project's mods (its
 * session) fills them in; the shell only draws what is there, each part with `data-slot` for the inspect layer.
 */
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { NavRow } from "#lib/workspace/mod-nav.ts";

export type ModSlot = keyof ModSlotEntries;

export interface ModRailApp {
	key: string;
	mod: string;
	label: string;
	icon: IconName;
	href: string;
	count?: number;
}

export interface ModSection {
	key: string;
	mod: string;
	label: string;
	rows: { key: string; label: string; icon: IconName; href: string; count?: number; current?: boolean }[];
}

/** A top bar action, a status bar item or a right panel tab a mod adds. */
export interface ModItem {
	key: string;
	mod: string;
	label: string;
	icon: IconName;
	/** Where it goes when pressed (a link item). */
	href?: string;
	/** The mod's view drawn in it (`<mod>/<id>` in the view registry). */
	view?: string;
	count?: number;
}

/** A row of the phone's More sheet. */
export interface ModPhoneRow {
	key: string;
	mod: string;
	label: string;
	icon: IconName;
	href: string;
	count?: number;
	current?: boolean;
}

export interface ModSlotEntries {
	"rail.app": ModRailApp;
	"sidebar.section": ModSection;
	"topbar.action": ModItem;
	"statusbar.item": ModItem;
	"panel.tab": ModItem;
	"phone.more": ModPhoneRow;
}

export const MOD_SLOTS: readonly ModSlot[] = ["rail.app", "sidebar.section", "topbar.action", "statusbar.item", "panel.tab", "phone.more"];

type Given = { [S in ModSlot]?: ModSlotEntries[S][] };

/** What the slots need to know of a mod beyond its rows. */
export interface ModInfo {
	id: string;
	name?: string | null;
	foldedInto?: string | null;
}

/** A mod's section heading: its name, else its id made readable (`health-checks` → `Health checks`). */
export function modLabel(id: string, name?: string | null): string {
	const given = name?.trim();
	if (given) return given;
	const words = id.replace(/[-_.]+/g, " ").trim();
	return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}

/** What the chrome slots need of a registered view (`#lib/views/registry.svelte.ts`). */
export interface SlotView {
	key: string;
	mod: string;
	view: { title: string; slots: readonly string[] };
}

/** The chrome slots a view can name, by their names now. */
const CHROME_VIEW_SLOTS = ["topbar.action", "statusbar.item", "panel.tab"] as const;
type ChromeViewSlot = (typeof CHROME_VIEW_SLOTS)[number];

/** The right panel tab id a mod's view is drawn in (`slot:` is the panel's prefix, the rest the `PanelTab` key). */
export const VIEW_TAB_PREFIX = "mod:";
export const viewTabKey = (viewKey: string): string => `${VIEW_TAB_PREFIX}${viewKey}`;
/** The view key of a right panel tab id (`slot:mod:<mod>/<id>`), or null when the tab is not a mod's view. */
export function viewOfTab(tabId: string): string | null {
	const key = tabId.startsWith("slot:") ? tabId.slice(5) : tabId;
	return key.startsWith(VIEW_TAB_PREFIX) ? key.slice(VIEW_TAB_PREFIX.length) : null;
}

/**
 * The mods' views of the chrome slots (O34) as entries: a view that names `topbar.action`, `statusbar.item` or
 * `panel.tab` gets that slot's entry, labelled with the view's title. Only the new names count: the old `pane.tab`
 * was a project's page tab, and those views draw as the mod's page now (O32), not in the right panel. A mod folded
 * into a core app (`foldedInto`) adds nothing; `core` views are Yard's own and are drawn by their pages.
 */
export function viewEntries(views: readonly SlotView[], mods: readonly ModInfo[] = []): Pick<Given, ChromeViewSlot> {
	const folded = new Set(mods.filter((m) => m.foldedInto).map((m) => m.id));
	const out: Record<ChromeViewSlot, ModItem[]> = { "topbar.action": [], "statusbar.item": [], "panel.tab": [] };
	for (const v of views) {
		if (v.mod === "core" || folded.has(v.mod)) continue;
		for (const slot of CHROME_VIEW_SLOTS) {
			if (v.view.slots.includes(slot)) out[slot].push({ key: v.key, mod: v.mod, label: v.view.title, icon: "puzzle", view: v.key });
		}
	}
	return out;
}

/** A chrome entry, as `ChromeSlots` (`#lib/shell/panel/slots.svelte.ts`) takes them, without its body. */
export interface ChromeEntry {
	key: string;
	label: string;
	icon: IconName;
	onpress: () => void;
}

/**
 * The mods' top bar actions, status bar items and panel tabs, ready for the chrome: a link entry goes to its `href`;
 * a view entry opens the right panel on that view's tab. Every view in any of the three slots gets a tab (`tabs`) to
 * be drawn in, once, so a top bar button's view has somewhere to show.
 */
export function chromeEntries(slots: Pick<ModSlots, "entries">, act: { go: (href: string) => void; show: (tabKey: string) => void }): { actions: ChromeEntry[]; items: ChromeEntry[]; tabs: { key: string; label: string; icon: IconName; view: string }[] } {
	const press = (e: ModItem) => () => (e.view ? act.show(viewTabKey(e.view)) : e.href ? act.go(e.href) : undefined);
	const entry = (e: ModItem): ChromeEntry => ({ key: `${e.mod}:${e.key}`, label: e.label, icon: e.icon, onpress: press(e) });
	const tabs = new Map<string, { key: string; label: string; icon: IconName; view: string }>();
	for (const slot of ["panel.tab", "topbar.action", "statusbar.item"] as const) {
		for (const e of slots.entries(slot)) if (e.view && !tabs.has(e.view)) tabs.set(e.view, { key: viewTabKey(e.view), label: e.label, icon: e.icon, view: e.view });
	}
	return { actions: slots.entries("topbar.action").map(entry), items: slots.entries("statusbar.item").map(entry), tabs: [...tabs.values()] };
}

/** The mods' entries of every slot, by who gave them (a project's session, a test). */
export class ModSlots {
	#by = $state.raw<Record<string, Given>>({});

	/** Every entry of one slot, in the order their sources gave them. */
	entries<S extends ModSlot>(slot: S): ModSlotEntries[S][] {
		return Object.values(this.#by).flatMap((e) => (e[slot] ?? []) as ModSlotEntries[S][]);
	}

	get railApps(): ModRailApp[] {
		return this.entries("rail.app");
	}

	get sections(): ModSection[] {
		return this.entries("sidebar.section");
	}

	get phoneRows(): ModPhoneRow[] {
		return this.entries("phone.more");
	}

	/** Which mods fill a slot now (for the inspect layer's label and its switch). */
	modsIn(slot: ModSlot): string[] {
		return [...new Set(this.entries(slot).map((e) => e.mod))];
	}

	/**
	 * Puts `source`'s entries in, in place of what it gave before. Returns the take-back. `rail` and `sections` are
	 * the first two slots' older names.
	 */
	set(source: string, entries: Given & { rail?: ModRailApp[]; sections?: ModSection[] }): () => void {
		const { rail, sections, ...rest } = entries;
		const given: Given = { ...rest };
		if (rail) given["rail.app"] = [...(given["rail.app"] ?? []), ...rail];
		if (sections) given["sidebar.section"] = [...(given["sidebar.section"] ?? []), ...sections];
		this.#by = { ...this.#by, [source]: given };
		return () => {
			const { [source]: _gone, ...left } = this.#by;
			this.#by = left;
		};
	}

	/** Adds entries to one slot for `source`, beside what it gave the other slots. Returns the take-back of these. */
	add<S extends ModSlot>(source: string, slot: S, items: ModSlotEntries[S][]): () => void {
		const mine = this.#by[source] ?? {};
		this.#by = { ...this.#by, [source]: { ...mine, [slot]: [...((mine[slot] ?? []) as ModSlotEntries[S][]), ...items] } };
		return () => {
			const now = this.#by[source];
			if (!now) return;
			const left = ((now[slot] ?? []) as ModSlotEntries[S][]).filter((e) => !items.includes(e));
			this.#by = { ...this.#by, [source]: { ...now, [slot]: left } };
		};
	}

	/**
	 * A project's mod rows (`navRows`) into the slots: `top` rows on the rail, the rest one sidebar section per mod
	 * (headed by the mod's name, from `mods`), and every row marked `phone` in the More sheet as well. A mod folded into
	 * a core app (`foldedInto`) adds nothing: its views are that app's now.
	 */
	setRows(source: string, rows: readonly NavRow[], mods: readonly ModInfo[] = []): () => void {
		const info = new Map(mods.map((m) => [m.id, m]));
		const rail: ModRailApp[] = [];
		const sections = new Map<string, ModSection>();
		const phone: ModPhoneRow[] = [];
		for (const row of rows) {
			if (info.get(row.mod)?.foldedInto) continue;
			if (row.where === "top") rail.push({ key: row.key, mod: row.mod, label: row.label, icon: row.icon, href: row.href, count: row.badge?.count });
			else {
				const section = sections.get(row.mod) ?? { key: row.mod, mod: row.mod, label: modLabel(row.mod, info.get(row.mod)?.name), rows: [] };
				section.rows.push({ key: row.key, label: row.label, icon: row.icon, href: row.href, count: row.badge?.count, current: row.current });
				sections.set(row.mod, section);
			}
			if (row.phone) phone.push({ key: row.key, mod: row.mod, label: row.label, icon: row.icon, href: row.href, count: row.badge?.count, current: row.current });
		}
		return this.set(source, { "rail.app": rail, "sidebar.section": [...sections.values()], "phone.more": phone });
	}

	/** The mods' views of the top bar, the status bar and the right panel (`viewEntries`), as `source`'s entries. */
	setViews(source: string, views: readonly SlotView[], mods: readonly ModInfo[] = []): () => void {
		return this.set(source, viewEntries(views, mods));
	}
}
