/** What the Docs home shows, worked out from the rows (pure): its sections for a project, for every project, and for a search. */
import { byAgent, docsIn, docTree, newest, type DocRow, type DocsPlace } from "./docs.svelte.ts";

export interface DocsSection {
	key: string;
	title: string;
	rows: DocRow[];
	/** All there are, when only the first are shown: "Show all 12". */
	total: number;
	/** Whose docs these are, in every project's home. */
	projectId?: string;
}

export interface HomeInput {
	rows: readonly DocRow[];
	place: DocsPlace;
	query: string;
	starred: (row: DocRow) => boolean;
	/** Research has a place of its own: its docs get a section instead of being among the others. */
	research: boolean;
	/** The projects of the `all` scope; null for one project's home. */
	projects: readonly { id: string; name: string }[] | null;
}

/** As many cards as the first rows of a screen hold. */
const FEW = 4;
const PER_PROJECT = 8;
/** With fewer docs than this, the last changed ones are in sight anyway. */
const MANY = 6;

export function homeSections(i: HomeInput): DocsSection[] {
	const section = (key: string, title: string, rows: DocRow[], max = Infinity): DocsSection => ({ key, title, rows: rows.slice(0, max), total: rows.length });
	const live = docsIn(i.rows, "all", i.query);
	const filled = (sections: DocsSection[]) => sections.filter((s) => s.rows.length);
	if (i.query.trim()) return filled([section("found", live.length === 1 ? "1 doc" : `${live.length} docs`, newest(live))]);
	if (i.place === "recent") return filled([section("recent", "Recent", docsIn(i.rows, "recent", ""))]);
	if (i.place === "agents") return filled([section("agents", "Drafted by agents", newest(live.filter(byAgent)))]);
	if (i.place === "starred") return filled([section("starred", "Starred", live.filter(i.starred))]);
	const head = [...(live.length > MANY ? [section("recent", "Recent", newest(live), FEW)] : []), section("starred", "Starred", live.filter(i.starred))];
	// "Recent" is a shortcut into the rest: it never says "Show all".
	if (head[0]?.key === "recent") head[0].total = head[0].rows.length;
	if (i.projects) return filled([...head, ...i.projects.map((p) => ({ ...section(`project:${p.id}`, p.name, newest(live.filter((r) => r.projectId === p.id)), PER_PROJECT), projectId: p.id }))]);
	const filed = (r: DocRow) => i.research && r.research;
	const own = live.filter((r) => !filed(r));
	const tree = docTree(own.filter((r) => !byAgent(r)));
	return filled([
		...head,
		section("docs", "Docs", tree.docs),
		...tree.folders.map((f) => section(`folder:${f.path}`, f.path, f.docs)),
		section("agents", "Drafted by agents", newest(own.filter(byAgent))),
		section("research", "Research", newest(live.filter(filed)), FEW),
	]);
}
