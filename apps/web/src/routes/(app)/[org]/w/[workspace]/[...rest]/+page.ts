import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/**
 * The old workspace addresses (`/<org>/w/<workspace>/…`, plan F54): redirects only. The org layout's `load` sends each
 * to its new page by the redirect table (`#lib/shell/legacy.ts`); one no row takes (a workspace that is gone, a page
 * that has no new home) lands on the org's home.
 */
export const load: PageLoad = ({ params }) => {
	redirect(308, `/${params.org}/all`);
};
