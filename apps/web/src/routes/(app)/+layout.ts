import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { withNext } from "#lib/state/nav.ts";
import type { LayoutLoad } from "./$types";

/** Where an account on the waitlist may go: its own settings, and the admin panel (to claim a fresh instance). */
const OPEN_WHILE_WAITING = /^\/(account|admin)(\/|$)/;

// Everything in this group needs a session, a verified email and an account let in from the waitlist.
export const load: LayoutLoad = async ({ url }) => {
	await auth.ensure();
	const here = url.pathname + url.search;
	if (auth.status !== "authed" || !auth.user) redirect(302, withNext("/signin", here));
	if (!auth.user.emailVerified) redirect(302, withNext("/verify", here));
	if (auth.user.pendingApproval && !OPEN_WHILE_WAITING.test(url.pathname)) redirect(302, "/waitlist");
};
