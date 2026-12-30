import { error } from "@sveltejs/kit";
import { SCOPE_APPS } from "#lib/shell/places.ts";
import type { PageLoad } from "./$types";

/** `/[org]/[scope]/<app>` for the project apps whose own route is not there yet (plan F37); other names are not pages. */
export const load: PageLoad = ({ params }) => {
	if (!SCOPE_APPS.has(params.app)) error(404, "Not found");
	return { app: params.app };
};
