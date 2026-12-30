import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/<org>`: the org's home is `/<org>/all` (the layout's `load` sends it there first; this is the route it needs). */
export const load: PageLoad = ({ params, url }) => {
	redirect(308, `/${params.org}/all${url.search}`);
};
