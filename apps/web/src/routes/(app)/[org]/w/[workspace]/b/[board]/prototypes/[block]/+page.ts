import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/** Boards are not a place any more: a prototype's old address opens at `<workspace>/prototypes/<block>`, on the board it was on. */
export const load: PageLoad = ({ params, url }) => {
	const search = new URLSearchParams(url.search);
	if (params.board !== "first") search.set("board", params.board);
	const query = search.toString();
	redirect(308, `/${params.org}/w/${params.workspace}/prototypes/${encodeURIComponent(params.block)}${query ? `?${query}` : ""}`);
};
