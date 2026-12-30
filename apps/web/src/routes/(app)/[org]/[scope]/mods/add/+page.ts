import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[KEY]/mods/add` (plan O31): add a mod to a project. All projects' is `/[org]/mods/add`. */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/mods/add${url.search}`);
};
