import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { withNext } from "#lib/format/nav.ts";
import type { LayoutLoad } from "./$types";

/** Where an account waiting for early access may go: its own settings, and the admin panel (to claim a fresh instance). */
const OPEN_WHILE_WAITING = /^\/(account|admin)(\/|$)/;

const ONBOARDING = /^\/onboarding(\/|$)/;

// Everything in this group needs a session, a verified email and an account let in to early access.
export const load: LayoutLoad = async ({ url }) => {
	await auth.ensure();
	const here = url.pathname + url.search;
	if (auth.status !== "authed" || !auth.user) redirect(302, withNext("/signin", here));
	if (!auth.user.emailVerified) redirect(302, withNext("/verify", here));
	if (auth.user.pendingApproval && !OPEN_WHILE_WAITING.test(url.pathname)) redirect(302, "/early-access");
	// A new account chooses how Yard looks and what the agent reads once, then goes on to where it was going.
	if (!auth.user.onboarded && !auth.user.pendingApproval && !ONBOARDING.test(url.pathname)) redirect(302, withNext("/onboarding", here));
};
