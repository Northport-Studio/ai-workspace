import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { withNext } from "#lib/format/nav.ts";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ url }) => {
	// Only a browser that has signed in asks: an anonymous visit goes to sign in with no 401 in the console.
	await auth.ensureIfSeen();
	if (auth.status !== "authed" || !auth.user) redirect(302, withNext("/signin", url.pathname));
	if (!auth.user.emailVerified) redirect(302, withNext("/verify", url.pathname));
	if (!auth.user.pendingApproval) redirect(302, "/app");
};
