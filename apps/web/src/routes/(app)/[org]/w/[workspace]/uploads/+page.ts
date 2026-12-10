import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

export const ssr = false;

/** The Uploads page went: uploads are the `uploads/` folder of the workspace's files, browsed in Everything. */
export const load: PageLoad = ({ params }) => {
	redirect(308, `/${params.org}/w/${params.workspace}/everything?dir=uploads`);
};
