import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[KEY]/mods` (plan O31): a project's mods. All projects' are the org's page, `/[org]/mods`. */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/mods${url.search}`);
};
