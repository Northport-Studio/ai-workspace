import { error } from "@sveltejs/kit";
import { isScope } from "#lib/shell/places.ts";
import type { LayoutLoad } from "./$types";

/** `/[org]/[scope]/…` (plan F37): the scope is a project key (`SHED`) or `all`; anything else is not a page. */
export const load: LayoutLoad = ({ params }) => {
	if (!isScope(params.scope)) error(404, "Not found");
	return { scope: params.scope };
};
