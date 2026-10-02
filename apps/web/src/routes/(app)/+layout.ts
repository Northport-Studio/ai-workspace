import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { withNext } from "#lib/state/nav.ts";
import type { LayoutLoad } from "./$types";

// Everything in this group needs a session, and a verified email where the instance demands one.
export const load: LayoutLoad = async ({ url }) => {
	await auth.ensure();
	const here = url.pathname + url.search;
	if (auth.status !== "authed" || !auth.user) redirect(302, withNext("/signin", here));
	if (auth.verificationRequired && !auth.user.emailVerified) redirect(302, withNext("/verify", here));
};
