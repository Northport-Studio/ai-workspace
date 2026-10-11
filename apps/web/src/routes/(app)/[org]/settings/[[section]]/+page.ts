import { redirect } from "@sveltejs/kit";
import { orgSettingsFromPath } from "#lib/org-settings/tabs.ts";
import type { PageLoad } from "./$types";

/*
 * The settings pages are sections of the organization settings dialog now. An old address (`/{org}/settings/members`,
 * Stripe coming back to `/{org}/settings/billing?checkout=done`) opens that section over the organization's home.
 */
export const load: PageLoad = ({ params, url }) => {
	redirect(302, orgSettingsFromPath(params.org, params.section, url.search));
};
