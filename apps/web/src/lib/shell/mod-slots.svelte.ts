/**
 * The shell's ModNavHooks slots (plan F38): what mods add to the frame. `rail.app` is an app button on the rail (after
 * Yard's own); `sidebar.section` is a section of the sidebar (after Saved views). A mod's rows come from `mod.json`'s
 * `nav` (`#lib/workspace/mod-nav.ts`): rows placed `top` go on the rail, the rest in the mod's sidebar section.
 * Whoever knows a project's mods (its session) fills them in; the shell only draws what is there.
 */
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { NavRow } from "#lib/workspace/mod-nav.ts";

export type ModSlot = "rail.app" | "sidebar.section";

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

export interface ModSlotEntries {
	"rail.app": ModRailApp;
	"sidebar.section": ModSection;
}

/** The mods' entries of both slots, by who gave them (a project's session, a test). */
export class ModSlots {
	#by = $state.raw<Record<string, { rail: ModRailApp[]; sections: ModSection[] }>>({});

	get railApps(): ModRailApp[] {
		return Object.values(this.#by).flatMap((e) => e.rail);
	}

	get sections(): ModSection[] {
		return Object.values(this.#by).flatMap((e) => e.sections);
	}

	/** Puts `source`'s entries in, in place of what it gave before. Returns the take-back. */
	set(source: string, entries: { rail?: ModRailApp[]; sections?: ModSection[] }): () => void {
		this.#by = { ...this.#by, [source]: { rail: entries.rail ?? [], sections: entries.sections ?? [] } };
		return () => {
			const { [source]: _gone, ...rest } = this.#by;
			this.#by = rest;
		};
	}

	/** A project's mod rows (`navRows`) into the slots: `top` rows on the rail, the rest one sidebar section per mod. */
	setRows(source: string, rows: readonly NavRow[]): () => void {
		const rail: ModRailApp[] = [];
		const sections = new Map<string, ModSection>();
		for (const row of rows) {
			if (row.where === "top") rail.push({ key: row.key, mod: row.mod, label: row.label, icon: row.icon, href: row.href, count: row.badge?.count });
			else {
				const section = sections.get(row.mod) ?? { key: row.mod, mod: row.mod, label: row.mod, rows: [] };
				section.rows.push({ key: row.key, label: row.label, icon: row.icon, href: row.href, count: row.badge?.count, current: row.current });
				sections.set(row.mod, section);
			}
		}
		return this.set(source, { rail, sections: [...sections.values()] });
	}
}
