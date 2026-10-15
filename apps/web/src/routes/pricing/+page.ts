import type { PlanList } from "@yard/shared/contract";
import { API_URL } from "#lib/env.ts";

// The pricing page is static HTML, like the marketing page: rendered at build time, then hydrated.
export const prerender = true;
export const ssr = true;

/**
 * The plans as the API has them when the page is built (`GET /v1/plans`); the page asks again when it loads, so a
 * change in Admin → Plans shows without a redeploy. A build without an API renders the page without rows.
 */
export async function load({ fetch }): Promise<{ plans: PlanList | null }> {
	try {
		const res = await fetch(`${API_URL}/v1/plans`, { signal: AbortSignal.timeout(5000) });
		return { plans: res.ok ? ((await res.json()) as PlanList) : null };
	} catch {
		return { plans: null };
	}
}
