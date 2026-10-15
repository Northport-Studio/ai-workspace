import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/** A board's own address: boards are not a place any more, the workspace's docs are. */
export const load: PageLoad = ({ params }) => {
	redirect(308, `/${params.org}/w/${params.workspace}/docs`);
};
