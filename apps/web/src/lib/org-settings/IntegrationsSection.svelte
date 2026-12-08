<script lang="ts">
	/* Organization settings, Integrations: services connected for everyone in the organization. */
	import type { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";

	interface Props {
		orgState: OrgState;
		/** The organization's integrations, made by the org layout while this section is open. */
		integrations: IntegrationsState;
	}

	let { orgState, integrations }: Props = $props();

	const org = $derived(orgState.org);
	$effect(() => {
		if (orgState.org?.id) void integrations.load();
	});
</script>

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-integrations">
		<IntegrationsPanel
			{integrations}
			description="Services connected for everyone in {org.name}. A member who has connected their own key under Integrations in their account uses theirs instead."
			readOnlyText="Only org admins can connect or change it."
		/>
	</div>
{/if}
