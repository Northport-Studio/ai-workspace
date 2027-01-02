<script lang="ts">
	/* Settings › Integrations, the org's part: services connected for everyone in the organization. */
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { integrationsSection } from "./integrations-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const { integrations } = integrationsSection(() => orgState);
	const org = $derived(orgState.org);
</script>

{#if org}
	<div class="flex w-full min-w-0 flex-col gap-3" data-page="settings-integrations">
		<IntegrationsPanel {integrations} readOnlyText="Only org admins can connect or change it." footnote />
	</div>
{/if}
