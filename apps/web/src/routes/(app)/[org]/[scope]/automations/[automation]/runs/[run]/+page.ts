import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[scope]/automations/[automation]/runs/[run]` (A77): the list with the automation selected, its runs beside it. */
export const load: PageLoad = ({ params }) => {
	redirect(307, `/${params.org}/${params.scope}/automations?automation=${encodeURIComponent(params.automation)}&runId=${encodeURIComponent(params.run)}`);
};
