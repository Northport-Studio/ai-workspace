import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { safeNext } from "#lib/format/nav.ts";
import type { PageLoad } from "./$types";

// Someone already signed in has nothing to do here.
export const load: PageLoad = async ({ url }) => {
	await auth.ensureIfSeen();
	if (auth.status === "authed") redirect(302, safeNext(url.searchParams.get("next")) ?? "/app");
};
