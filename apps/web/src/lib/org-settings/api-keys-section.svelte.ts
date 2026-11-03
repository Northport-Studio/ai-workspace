import { ApiKeysState } from "#lib/state/api-keys.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";

/** Organization settings, API keys: loaded for admins once the organization is known. Call while the section starts. */
export function apiKeysSection(orgState: () => OrgState) {
	const keys = new ApiKeysState(() => {
		const org = orgState().org;
		return org ? { kind: "org", orgId: org.id } : null;
	});

	$effect(() => {
		if (orgState().org?.id && orgState().isAdmin) void keys.load();
	});

	return { keys };
}
