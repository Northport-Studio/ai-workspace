import { onMount } from "svelte";
import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";

/** Account → Integrations: the signed-in person's own keys for outside services. Call while the tab starts. */
export function integrationsTab() {
	const integrations = new IntegrationsState(() => ({ kind: "user" }));
	onMount(() => void integrations.load());
	return { integrations };
}
