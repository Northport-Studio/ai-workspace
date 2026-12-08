<script lang="ts">
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import { integrationsTab } from "./integrations-tab.svelte.ts";

	const { integrations } = integrationsTab();
</script>

<div class="contents" data-page="account-integrations">
	<IntegrationsPanel {integrations} description="Outside services you connect with your own key. Yours is used before your organization's, and only for you." />
</div>
