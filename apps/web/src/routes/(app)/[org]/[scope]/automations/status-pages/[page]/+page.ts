import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** `/[org]/[scope]/automations/status-pages/[page]` (A77): the status page's editor under the Status tab. */
export const load: PageLoad = ({ params }) => {
	redirect(307, `/${params.org}/${params.scope}/automations/status/${encodeURIComponent(params.page)}`);
};
