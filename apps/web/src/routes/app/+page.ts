import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import type { PageLoad } from "./$types";

// `/app` has no screen of its own: it sends each person to the right place.
export const load: PageLoad = async () => {
	await auth.ensure();
	if (auth.status !== "authed") redirect(302, "/signin");
	const first = auth.orgs[0];
	if (!first) redirect(302, "/setup");
	const last = localStorage.getItem(LAST_ORG_KEY);
	const slug = auth.orgs.some((o) => o.slug === last) ? last : first.slug;
	redirect(302, `/${slug}`);
};
