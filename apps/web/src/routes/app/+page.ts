import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import type { PageLoad } from "./$types";

// `/app` has no screen of its own: it sends each person to the right place. `?ask=` (the docs' "Ask the agent")
// comes along: the organisation's shell opens Ask with the question.
export const load: PageLoad = async ({ url }) => {
	await auth.ensure();
	if (auth.status !== "authed") redirect(302, "/signin");
	const first = auth.orgs[0];
	if (!first) redirect(302, "/setup");
	const last = localStorage.getItem(LAST_ORG_KEY);
	const slug = auth.orgs.some((o) => o.slug === last) ? last : first.slug;
	const ask = url.searchParams.get("ask")?.trim();
	redirect(302, `/${slug}${ask ? `?ask=${encodeURIComponent(ask)}` : ""}`);
};
