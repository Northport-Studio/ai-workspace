import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[scope]/automations/checks` (A77, where old Monitors go): the Health tab, checks and heartbeats. */
export const load: PageLoad = ({ params }) => {
	redirect(307, `/${params.org}/${params.scope}/automations?tab=health`);
};
