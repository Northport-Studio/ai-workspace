<script lang="ts">
	import { onMount } from "svelte";
	import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";

	const integrations = new IntegrationsState(() => ({ kind: "user" }));
	onMount(() => void integrations.load());
</script>

<svelte:head><title>Integrations · Account · Yard</title></svelte:head>

<div class="contents" data-page="account-integrations">
	<IntegrationsPanel {integrations} description="Outside services you connect with your own key. Yours is used before your organization's, and only for you." />
</div>
