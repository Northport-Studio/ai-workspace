import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/**
 * Boards went: an old `/b/<board>/…` address opens what it was of, in the workspace. A prototype and Uploads keep
 * their search params (`?doc=`); anything else of a board (the board itself, its docs) is the workspace's Docs.
 */
export const load: PageLoad = ({ params, url }) => {
	const [, page, block] = params.rest.split("/");
	const query = url.search;
	const base = `/${params.org}/w/${params.workspace}`;
	if (page === "prototypes" && block) redirect(308, `${base}/prototypes/${encodeURIComponent(block)}${query}`);
	if (page === "uploads") redirect(308, `${base}/uploads${query}`);
	redirect(308, `${base}/docs`);
};
