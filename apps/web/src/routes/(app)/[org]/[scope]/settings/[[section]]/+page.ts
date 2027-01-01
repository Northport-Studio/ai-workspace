import { error, redirect } from "@sveltejs/kit";
import { sectionById } from "#lib/settings/registry.ts";
import type { PageLoad } from "./$types";

/**
 * `/[org]/[KEY]/settings/[[section]]` (plan O9): a project's settings. `all` has no project settings: its address is
 * the org's same section (or Settings).
 */
export const load: PageLoad = ({ params, url }) => {
	if (params.scope === "all") redirect(307, `/${params.org}/settings${params.section && sectionById(params.section, "org-page") ? `/${params.section}` : ""}${url.search}`);
	if (params.section && !sectionById(params.section, "project")) error(404, "No such settings section");
	return { section: params.section };
};
