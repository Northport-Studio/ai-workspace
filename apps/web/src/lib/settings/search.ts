/**
 * "Find a setting" (plan O9) and who may open a section. Pure: the settings page hands in the sections and the
 * person's role, and draws what comes back.
 */
import type { SettingsSectionDef } from "./registry.ts";

/** Whether the person may open a section: admin-only sections are shown to everyone, disabled for non-admins. */
export function sectionAccess(section: Pick<SettingsSectionDef, "admin" | "level">, ctx: { isAdmin: boolean; orgName?: string }): { disabled: boolean; reason: string | null } {
	if (section.admin && !ctx.isAdmin) return { disabled: true, reason: `Only admins of ${ctx.orgName ?? "the org"} can open this` };
	return { disabled: false, reason: null };
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * How well a section answers `query`: 0 when it does not. Every word of the query must be found; a title that starts
 * with the query beats a word of the title, which beats a keyword, which beats the description.
 */
export function scoreSection(section: Pick<SettingsSectionDef, "title" | "keywords" | "description" | "id">, query: string): number {
	const q = norm(query);
	if (!q) return 1;
	const title = norm(section.title);
	const keywords = section.keywords.map(norm);
	const description = norm(section.description);
	let score = 0;
	for (const word of q.split(" ")) {
		const inTitle = title.split(" ").some((w) => w.startsWith(word));
		const inKeyword = keywords.some((k) => k.split(" ").some((w) => w.startsWith(word)));
		const inId = section.id.includes(word);
		const inDescription = description.includes(word);
		if (!inTitle && !inKeyword && !inId && !inDescription) return 0;
		score += inTitle ? 4 : inKeyword || inId ? 2 : 1;
	}
	if (title.startsWith(q)) score += 10;
	else if (keywords.some((k) => k.startsWith(q))) score += 3;
	return score;
}

export interface SettingsHit<S> {
	section: S;
	score: number;
}

/** The sections that answer `query`, best first; the registry's order breaks ties. Empty query: every section. */
export function searchSettings<S extends Pick<SettingsSectionDef, "title" | "keywords" | "description" | "id">>(sections: readonly S[], query: string): S[] {
	return sections
		.map((section, i) => ({ section, i, score: scoreSection(section, query) }))
		.filter((h) => h.score > 0)
		.sort((a, b) => b.score - a.score || a.i - b.i)
		.map((h) => h.section);
}
