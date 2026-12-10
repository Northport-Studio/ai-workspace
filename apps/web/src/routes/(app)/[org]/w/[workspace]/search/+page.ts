import { redirect } from "@sveltejs/kit";
import { everythingFromSearch } from "#lib/everything/redirects.ts";
import type { PageLoad } from "./$types";

export const ssr = false;

/** The Search page went into Everything: what was searched, and the kind it was filtered by, carry over. */
export const load: PageLoad = ({ params, url }) => {
	redirect(308, `/${params.org}/w/${params.workspace}/everything${everythingFromSearch(url.searchParams)}`);
};
