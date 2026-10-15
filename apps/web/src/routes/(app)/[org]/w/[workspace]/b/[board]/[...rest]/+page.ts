import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/** Any other old `/b/<board>/…` address (the board itself, its docs): the workspace's docs. */
export const load: PageLoad = ({ params }) => {
	redirect(308, `/${params.org}/w/${params.workspace}/docs`);
};
