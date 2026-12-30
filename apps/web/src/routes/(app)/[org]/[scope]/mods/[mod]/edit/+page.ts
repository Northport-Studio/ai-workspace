import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/all/mods/<id>/edit` (plan O33): a mod seen from no one project is edited from the org's Mods. */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/mods/${params.mod}/edit${url.search}`);
};
