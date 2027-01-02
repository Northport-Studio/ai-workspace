/**
 * The settings pages in the global palette: typing "billing" or "theme" lists the section that holds it. Rows come
 * from the settings registry (`lib/settings/registry.ts`): the org page's sections (admin-only ones for admins), and
 * the project's sections when a project is in view. Shown only for a query, best match first.
 */
import { commandScore } from "#lib/palette/rank.ts";
import { ORG_PAGE_SECTIONS, PROJECT_SECTIONS, sectionHref, type SettingsSectionDef } from "#lib/settings/registry.ts";
import type { PaletteSource, SourceRow } from "./palette.svelte.ts";

export interface SettingsSourceInput {
	org: () => string | null;
	/** The project in view (its key), or null. */
	project: () => string | null;
	admin: () => boolean;
	goto: (href: string) => void;
}

const SHOWN = 6;
const LEVEL_WORD = { you: "Your settings", shared: "Settings", org: "Organization settings", project: "Project settings" } as const;

/** The sections a person may open here, as palette rows, matched against `query` (none for an empty query). */
export function settingsRows(query: string, input: { org: string | null; project: string | null; admin: boolean }, open: (href: string) => void): SourceRow[] {
	const q = query.trim();
	if (!q || !input.org) return [];
	const org = input.org;
	const sections: SettingsSectionDef[] = [...ORG_PAGE_SECTIONS.filter((s) => input.admin || !s.admin), ...(input.project ? PROJECT_SECTIONS : [])];
	return sections
		.map((s) => ({ s, score: commandScore({ id: s.id, section: "Settings", title: s.title, keywords: `${s.description} ${s.keywords.join(" ")}`, run: () => {} }, q) }))
		.filter((r): r is { s: SettingsSectionDef; score: number } => r.score !== null)
		.sort((a, b) => b.score - a.score)
		.slice(0, SHOWN)
		.map(({ s }) => {
			const href = sectionHref(org, s, input.project);
			return {
				id: `settings:${s.level}:${s.id}`,
				label: s.title,
				icon: s.icon,
				type: LEVEL_WORD[s.level],
				group: "Settings",
				run: ({ newTab }) => (newTab ? void window.open(href, "_blank", "noopener") : open(href)),
			};
		});
}

/** A palette source listing the settings sections that match what is typed. */
export function settingsSource(input: SettingsSourceInput): PaletteSource {
	let query = $state("");
	return {
		id: "settings",
		opened: () => (query = ""),
		query: (q) => (query = q),
		rows: () => settingsRows(query, { org: input.org(), project: input.project(), admin: input.admin() }, input.goto),
	};
}
