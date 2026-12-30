import { redirect } from "@sveltejs/kit";
import { apiLookups, legacyRedirect, maybeFolded, maybeLegacy } from "#lib/shell/legacy.ts";
import type { LayoutLoad } from "./$types";

/**
 * The old addresses (plan DM40, `@yard/shared/redirects`): an old address whose new place is built answers 308 to it.
 * The app is a static SPA (no server hooks), so the redirect is thrown here, before the page loads; the client
 * follows it. The org's bare address is its home, `/[org]/all`.
 */
export const load: LayoutLoad = async ({ url, params }) => {
	const org = params.org;
	if (maybeLegacy(org, url) || maybeFolded(org, url)) {
		const found = await legacyRedirect(org, url, apiLookups(org));
		if (found) redirect(308, found.href);
	}
	if (url.pathname.replace(/\/+$/, "") === `/${org}`) redirect(308, `/${org}/all${url.search}`);
};
