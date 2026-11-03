<script lang="ts">
	/* Organization settings, Integrations: services connected for everyone in the organization. */
	import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import IntegrationsPanel from "#lib/settings/IntegrationsPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const org = $derived(orgState.org);
	const integrations = new IntegrationsState(() => ({ kind: "org", orgId: orgState.org?.id ?? "", canEdit: orgState.isAdmin }));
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
