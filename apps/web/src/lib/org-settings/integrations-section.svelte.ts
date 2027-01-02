import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";

/** Settings › Integrations, the org's part: loaded once the org is known. Call while the part starts. */
export function integrationsSection(orgState: () => OrgState) {
	const integrations = new IntegrationsState(() => ({ kind: "org", orgId: orgState().org?.id ?? "", canEdit: orgState().isAdmin }));

	$effect(() => {
		if (orgState().org?.id) void integrations.load();
	});

	return { integrations };
}
