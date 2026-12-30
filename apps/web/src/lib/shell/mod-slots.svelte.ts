/**
 * The shell's mod slots (plans F38, F47): what mods add to the frame.
 *
 * - `rail.app`: an app button on the rail (after Yard's own).
 * - `sidebar.section`: a section of the sidebar (after Saved views).
 * - `topbar.action`: a button in the top bar; `statusbar.item`: an item in the status bar; `panel.tab`: a tab of the
 *   right panel. Each is a mod's view of that slot (`view`, its registry key) or a link (`href`).
 * - `phone.more`: a row of the phone's More sheet (a nav row marked `phone: true`).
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
}
