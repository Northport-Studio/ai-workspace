<script lang="ts">
	import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import { McpServersState } from "#lib/integrations/mcp-servers.svelte.ts";
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import McpServersPanel from "#lib/settings/McpServersPanel.svelte";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const integrations = new IntegrationsState(() => ({ kind: "org", orgId: orgState.org?.id ?? "", canEdit: orgState.isAdmin }));
	const servers = new McpServersState(() => ({ kind: "org", orgId: orgState.org?.id ?? "", canEdit: orgState.isAdmin }));
	$effect(() => {
		if (!orgState.org?.id) return;
		void integrations.load();
		void servers.load();
	});
</script>

<svelte:head><title>Integrations · Settings · {org?.name ?? "Yard"}</title></svelte:head>

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-integrations">
		<IntegrationsPanel
			{integrations}
			description="Services connected for everyone in {org.name}. A member who has connected their own key under Integrations in their account uses theirs instead."
			readOnlyText="Only org admins can connect or change it."
		/>
		<McpServersPanel {servers} description="MCP servers every member's agent turns get. Only org admins add or change them; a member's own server of the same name wins." />
	</div>
{/if}
