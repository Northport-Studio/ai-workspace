import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[scope]/automations/incidents/[incident]` (A77): the Status tab with the incident open. */
export const load: PageLoad = ({ params }) => {
	redirect(307, `/${params.org}/${params.scope}/automations/status?incident=${encodeURIComponent(params.incident)}`);
};
