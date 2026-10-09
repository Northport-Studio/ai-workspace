import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** Old links to this page land on the runners: hosting is a feature of a runner now; the public edge is under Public hosting. */
export const load: PageLoad = () => {
	redirect(301, "/admin/runners");
};
