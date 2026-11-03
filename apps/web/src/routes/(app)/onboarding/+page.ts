import { redirect } from "@sveltejs/kit";
import { auth } from "#lib/state/auth.svelte.ts";
import { safeNext } from "#lib/format/nav.ts";
import type { PageLoad } from "./$types";

// Shown once per account: someone who finished or skipped the steps goes on to where they were going.
export const load: PageLoad = async ({ url, parent }) => {
	await parent();
	if (auth.user?.onboarded) redirect(302, safeNext(url.searchParams.get("next")) ?? "/app");
};
