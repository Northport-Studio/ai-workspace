<script lang="ts">
	import OrgAgentsSection from "#lib/settings/sections/org-agents/OrgAgentsSection.svelte";
	import { OrgAgentsSystem } from "#lib/settings/sections/org-agents/org-agents.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// The org's Agents page (plan O14): the default agent, everyone's accounts and spend, and the crew presets.
	const orgState = getOrgState();
	const orgId = $derived(orgState.org?.id ?? null);
	const system = $derived(orgId ? new OrgAgentsSystem(orgState) : null);
</script>

<svelte:head><title>Agents · Yard</title></svelte:head>

<div class="page" data-page="agents">
	<header class="head"><h1>Agents</h1><span class="p-c3">{orgState.org?.name ?? ""}</span></header>
	{#if system}
		{#key orgId}<OrgAgentsSection {system} />{/key}
	{/if}
</div>

<style>
	.page {
		flex: 1;
		min-width: 0;
		overflow: auto;
		padding: 24px 32px 48px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		max-width: 920px;
		width: 100%;
		margin: 0 auto;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}
	.head h1 {
		margin: 0;
		font-size: var(--text-xl);
		font-weight: 600;
	}
</style>
