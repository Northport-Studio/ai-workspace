import { error } from "@sveltejs/kit";
import { docBacklinks, docPage, docPages, neighbours } from "#lib/docs/docs.ts";
import type { EntryGenerator, PageLoad } from "./$types";

/** Every page in docs/public has an address here; the index is `/docs` itself and `api` has its own route (the reference). */
export const entries: EntryGenerator = () => docPages().filter((p) => p.slug !== "index" && p.slug !== "api").map((p) => ({ slug: p.slug }));

export const load: PageLoad = ({ params }) => {
	const page = params.slug === "index" ? undefined : docPage(params.slug);
	if (!page) error(404, "Not found");
	return { page, backlinks: docBacklinks(page.slug), ...neighbours(page.slug) };
};
