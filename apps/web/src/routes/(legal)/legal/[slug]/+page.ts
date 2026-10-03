import { error } from "@sveltejs/kit";
import { legalDoc, legalDocs } from "#lib/marketing/legal-docs.ts";
import type { EntryGenerator, PageLoad } from "./$types";

/** Every document in docs/legal also has a page here; terms and privacy keep their short addresses. */
export const entries: EntryGenerator = () => legalDocs().map((d) => ({ slug: d.slug }));

export const load: PageLoad = ({ params }) => {
	const doc = legalDoc(params.slug);
	if (!doc) error(404, "Not found");
	return { doc };
};
