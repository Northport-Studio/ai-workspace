import { redirect } from "@sveltejs/kit";
import { readShellFlag } from "#lib/shell/frame.svelte.ts";
import { apiLookups, legacyRedirect, maybeFolded, maybeLegacy } from "#lib/shell/legacy.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { LayoutLoad } from "./$types";

/**
 * The old addresses (plan DM40, `@yard/shared/redirects`): with the new shell on (`?shell=pane`, remembered, or the
 * account's `prefs.shell.v2`), an old address whose new place is built answers 308 to it. The app is a static SPA
 * (no server hooks), so the redirect is thrown here, before the page loads; the client follows it.
 */
export const load: LayoutLoad = async ({ url, params }) => {
	const org = params.org;
	const storage = typeof localStorage === "undefined" ? null : localStorage;
	const shell = readShellFlag(url.searchParams.get("shell"), storage, preferences.value.shell?.v2);
	if (shell && url.pathname.replace(/\/+$/, "") === `/${org}`) redirect(308, `/${org}/all${url.search}`);
	// A folded mod's old page (O59) is gone whichever shell is on: it always goes to the app it folded into.
	if ((shell && maybeLegacy(org, url)) || maybeFolded(org, url)) {
		const found = await legacyRedirect(org, url, apiLookups(org), { enabled: shell });
		if (found) redirect(308, found.href);
	}
	return { shell };
};
