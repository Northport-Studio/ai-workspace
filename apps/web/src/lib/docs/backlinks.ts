/**
 * "Linked to this page": which pages link to a page, built when the site is built from the links docs.ts reads out of
 * each page's Markdown (`page_links`). Pure, so the test can build an index from a few pages.
 */

/** A page as the index sees it: its address, its title and the pages it links to (slugs, repeats allowed). */
export interface LinkingPage {
	slug: string;
	title: string;
	links: readonly string[];
}

export interface Backlink {
	slug: string;
	title: string;
}

/**
 * Every linked page's backlinks, each linking page once, in the order the pages are given (reading order). A page's
 * links to itself (`#section` jumps written as `./this.md#x`) do not count.
 */
export function backlinkIndex(pages: readonly LinkingPage[]): Map<string, Backlink[]> {
	const index = new Map<string, Backlink[]>();
	for (const page of pages) {
		for (const target of new Set(page.links)) {
			if (target === page.slug) continue;
			let list = index.get(target);
			if (!list) index.set(target, (list = []));
			list.push({ slug: page.slug, title: page.title });
		}
	}
	return index;
}
