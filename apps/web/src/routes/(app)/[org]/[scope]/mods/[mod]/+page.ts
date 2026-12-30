import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/all/mods/<id>` (plan O32): a mod seen from no one project is the org's page, `/[org]/mods/<id>`. */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/mods/${params.mod}${url.search}`);
};
