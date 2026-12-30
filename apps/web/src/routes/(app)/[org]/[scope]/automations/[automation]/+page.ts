import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/**
 * `/[org]/[scope]/automations/[automation]` (A77, the address old actions and flows redirect to): the list with that
 * automation selected (by id or slug); `?tab=steps` is its flow editor.
 */
export const load: PageLoad = ({ params, url }) => {
	const base = `/${params.org}/${params.scope}/automations`;
	if (url.searchParams.get("tab") === "steps") redirect(307, `${base}/${encodeURIComponent(params.automation)}/edit`);
	redirect(307, `${base}?automation=${encodeURIComponent(params.automation)}`);
};
