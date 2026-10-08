<script lang="ts">
	import { onMount } from "svelte";
	import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import { McpServersState } from "#lib/integrations/mcp-servers.svelte.ts";
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import McpServersPanel from "#lib/settings/McpServersPanel.svelte";

	const integrations = new IntegrationsState(() => ({ kind: "user" }));
	const servers = new McpServersState(() => ({ kind: "user" }));
	onMount(() => {
		void integrations.load();
		void servers.load();
	});
</script>

<svelte:head><title>Integrations · Account · Yard</title></svelte:head>

<div class="contents" data-page="account-integrations">
	<IntegrationsPanel {integrations} description="Outside services you connect with your own key. Yours is used before your organization's, and only for you." />
	<McpServersPanel {servers} description="MCP servers your own agent turns get, in every workspace. Yours win over your organization's of the same name." />
</div>
