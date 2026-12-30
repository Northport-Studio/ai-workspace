import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/all/mods/<id>/publish` (plan O32): the org's page, `/[org]/mods/<id>/publish`. */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/mods/${params.mod}/publish${url.search}`);
};
