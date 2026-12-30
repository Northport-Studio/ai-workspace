/**
 * The docs palette (⌘K or `/`): the index is built with the site from docs/public (`docSearchIndex`), so it works on
 * the static pages without a server. Pages match on their title first, then a heading, then their words. Under the
 * pages come matching changelog entries and, for someone signed in, "Ask the agent" with what was typed (⌘↵ asks from
 * any row).
 */
import { goto } from "$app/navigation";
import type { PaletteItem } from "@yard/shared/ui";
import type { DocSearchEntry } from "./docs.ts";

/** The context key the docs layout shares its search under (the hub's search field opens it). */
export const DOCS_SEARCH = Symbol("docs-search");

export interface DocSearchSection {
	section: string;
	items: { id: string; title: string; hint?: string; href: string }[];
}

/** A changelog entry the palette can find (`CHANGES` from lib/site). */
export interface DocChange {
	title: string;
	area: string;
}

/** A palette row and where it goes. */
export interface DocsPaletteRow extends PaletteItem {
	href: string;
}

const LIMIT = 12;
const CHANGES_SHOWN = 3;
/** Where the changelog is read on the site. */
export const CHANGELOG_HREF = "/#whats-new";

const wordsOf = (query: string): string[] => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

export function searchDocs(index: DocSearchEntry[], query: string): DocSearchSection[] {
	const q = query.trim().toLowerCase();
	const words = wordsOf(query);
	// Before anything is typed: the first pages, in reading order.
	if (!words.length) return bySection(index.filter((entry) => !entry.id.includes("#")).slice(0, LIMIT));
	const scored = index
		.map((entry) => {
			const title = entry.title.toLowerCase();
			const text = entry.text.toLowerCase();
			let score = 0;
			for (const word of words) {
				if (title.startsWith(word)) score += 30;
				else if (title.includes(word)) score += 20;
				else if (text.includes(word)) score += 4;
				else return { entry, score: 0 };
			}
			if (title === q) score += 50;
			if (!entry.id.includes("#")) score += 2;
			return { entry, score };
		})
		.filter((row) => row.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, LIMIT);
	return bySection(scored.map((row) => row.entry));
}

/**
 * Results grouped by the sidebar topic they are listed under (Get started, Mods, Computers), the group of the best result
 * first. A page says what kind of page it is; a heading says which page it is on.
 */
function bySection(entries: DocSearchEntry[]): DocSearchSection[] {
	const sections = new Map<string, DocSearchSection>();
	for (const entry of entries) {
		let section = sections.get(entry.place);
		if (!section) sections.set(entry.place, (section = { section: entry.place, items: [] }));
		section.items.push({ id: entry.id, title: entry.title, hint: entry.where, href: entry.href });
	}
	return [...sections.values()];
}

/** The changelog entries every typed word is found in, newest first. Nothing before something is typed. */
export function searchChanges(changes: readonly DocChange[], query: string): DocChange[] {
	const words = wordsOf(query);
	if (!words.length) return [];
	return changes.filter((change) => words.every((word) => `${change.area} ${change.title}`.toLowerCase().includes(word))).slice(0, CHANGES_SHOWN);
}

/** "Ask the agent" goes to the app with the question; signed out, through sign-in first. */
export function askHref(question: string, signedIn: boolean): string {
	const app = `/app?ask=${encodeURIComponent(question.trim())}`;
	return signedIn ? app : `/signin?next=${encodeURIComponent(app)}`;
}

/** The palette's rows: Docs (with the topic as the row's type), Changelog, then Ask for someone signed in. */
export function docsPaletteRows(sections: DocSearchSection[], changes: DocChange[], query: string, signedIn: boolean): DocsPaletteRow[] {
	const rows: DocsPaletteRow[] = sections.flatMap((section) =>
		section.items.map((item) => ({ id: item.id, label: item.id.includes("#") ? `${item.hint} › ${item.title}` : item.title, icon: item.id.includes("#") ? ("hash" as const) : ("file-text" as const), type: section.section, group: "Docs", href: item.href })),
	);
	changes.forEach((change, i) => rows.push({ id: `change:${i}`, label: `${change.area} · ${change.title}`, icon: "newspaper", type: "Changelog", group: "Changelog", href: CHANGELOG_HREF }));
	if (signedIn && query.trim()) rows.push({ id: "ask", label: `Ask the agent: “${query.trim()}”`, icon: "bot", shortcut: "⌘↵", group: "Ask", href: askHref(query, true) });
	return rows;
}

export class DocsSearch {
	open = $state(false);
	query = $state("");
	/** Someone is signed in: the Ask row is there and ⌘↵ asks. */
	signedIn = $state(false);
	#index = $state.raw<DocSearchEntry[]>([]);
	#changes = $state.raw<readonly DocChange[]>([]);

	constructor(index: DocSearchEntry[], changes: readonly DocChange[] = []) {
		this.#index = index;
		this.#changes = changes;
	}

	readonly sections = $derived(searchDocs(this.#index, this.query));
	readonly items = $derived(docsPaletteRows(this.sections, searchChanges(this.#changes, this.query), this.query, this.signedIn));

	show(): void {
		this.query = "";
		this.open = true;
	}

	close(): void {
		this.open = false;
	}

	search(query: string): void {
		this.query = query;
	}

	/** ↵ opens the row; ⌘↵ asks the agent when signed in, otherwise opens the row in a new tab. */
	pick(item: PaletteItem, { newTab }: { newTab: boolean }): void {
		const row = this.items.find((r) => r.id === item.id);
		if (!row) return;
		this.close();
		if (newTab && this.signedIn && this.query.trim()) return void goto(askHref(this.query, true));
		if (newTab) return void window.open(row.href, "_blank", "noopener");
		void goto(row.href);
	}
}
