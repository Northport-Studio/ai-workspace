import { error, redirect } from "@sveltejs/kit";
import { sectionById } from "#lib/settings/registry.ts";
import { resolveRedirect } from "@yard/shared/redirects";
import type { PageLoad } from "./$types";

/** The settings rows need no lookups: they only rename sections and move query tabs into the path. */
const NO_LOOKUPS = { projectKey: async () => null, itemRef: async () => null };

/**
 * `/[org]/settings/[[section]]` (plan O9): You and Org settings. An old section address (`/settings/vault`,
 * `/settings/account?tab=security`, `/settings/projects?project=KEY&tab=runner`) answers 308 to its new one
 * (`@yard/shared/redirects`, rows `settings-*`).
 */
export const load: PageLoad = async ({ params, url }) => {
	const found = await resolveRedirect(params.org, url.pathname, url.search, NO_LOOKUPS);
	if (found && found.place === "settings" && found.href !== `${url.pathname}${url.search}`) redirect(308, found.href);
	if (params.section && !sectionById(params.section, "org-page")) error(404, "No such settings section");
	return { section: params.section };
};
