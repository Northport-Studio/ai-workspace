<script lang="ts">
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import { integrationsTab } from "./integrations-tab.svelte.ts";

	const { integrations } = integrationsTab();
</script>

<div class="contents" data-page="account-integrations">
	<IntegrationsPanel {integrations} />
</div>
