import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/** A board's Uploads, old address: the workspace's Uploads, on the board it was on. */
export const load: PageLoad = ({ params, url }) => {
	const search = new URLSearchParams(url.search);
	if (params.board !== "first") search.set("board", params.board);
	const query = search.toString();
	redirect(308, `/${params.org}/w/${params.workspace}/uploads${query ? `?${query}` : ""}`);
};
