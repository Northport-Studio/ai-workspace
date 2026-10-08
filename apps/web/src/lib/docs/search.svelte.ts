/**
 * Docs search: the index is built with the site from docs/public (`docSearchIndex`), so it works on the static
 * pages without a server. Pages match on their title first, then a heading, then their words.
 */
import { goto } from "$app/navigation";
import type { DocSearchEntry } from "./docs.ts";

export interface DocSearchSection {
	section: string;
	items: { id: string; title: string; hint?: string; href: string }[];
}

const LIMIT = 12;

export function searchDocs(index: DocSearchEntry[], query: string): DocSearchSection[] {
	const q = query.trim().toLowerCase();
	const words = q.split(/\s+/).filter(Boolean);
	if (!words.length) {
		// Before anything is typed: the pages, in reading order.
		const pages = index.filter((entry) => !entry.id.includes("#")).slice(0, LIMIT);
		return [{ section: "Pages", items: pages.map((entry) => ({ id: entry.id, title: entry.title, hint: entry.where, href: entry.href })) }];
	}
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
	const pages = scored.filter((row) => !row.entry.id.includes("#"));
	const headings = scored.filter((row) => row.entry.id.includes("#"));
	return [
		{ section: "Pages", items: pages.map(({ entry }) => ({ id: entry.id, title: entry.title, hint: entry.where, href: entry.href })) },
		{ section: "Sections", items: headings.map(({ entry }) => ({ id: entry.id, title: entry.title, hint: entry.where, href: entry.href })) },
	].filter((section) => section.items.length > 0);
}

export class DocsSearch {
	open = $state(false);
	query = $state("");
	selected = $state(0);
	#index = $state.raw<DocSearchEntry[]>([]);

	constructor(index: DocSearchEntry[]) {
		this.#index = index;
	}

	readonly sections = $derived(searchDocs(this.#index, this.query));
	readonly rows = $derived(this.sections.flatMap((section) => section.items));

	show(): void {
		this.query = "";
		this.selected = 0;
		this.open = true;
	}

	close(): void {
		this.open = false;
	}

	search(query: string): void {
		this.query = query;
		this.selected = 0;
	}

	move(delta: number): void {
		const count = this.rows.length;
		if (count) this.selected = (((this.selected + delta) % count) + count) % count;
	}

	pick(index = this.selected): void {
		const row = this.rows[index];
		if (!row) return;
		this.close();
		void goto(row.href);
	}
}
