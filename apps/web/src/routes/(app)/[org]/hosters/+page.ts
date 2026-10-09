import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** Old links to this page land on the Runners page: hosting is a feature of a runner now (Settings → Hosting). */
export const load: PageLoad = ({ params }) => {
	redirect(301, `/${params.org}/runners`);
};
