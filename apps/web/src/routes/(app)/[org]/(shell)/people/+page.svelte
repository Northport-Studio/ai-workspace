<script lang="ts">
	import PeopleSection from "#lib/settings/sections/people/PeopleSection.svelte";
	import { PeopleSystem } from "#lib/settings/sections/people/people.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// The org's People page (plan O16): the same members, guests and invites as Settings → Members.
	const orgState = getOrgState();
	const orgId = $derived(orgState.org?.id ?? null);
	const system = $derived(orgId ? new PeopleSystem(orgState) : null);
</script>

<svelte:head><title>People · Yard</title></svelte:head>

<div class="page" data-page="people">
	<header class="head"><h1>People</h1><span class="p-c3">{orgState.org?.name ?? ""}</span></header>
	{#if system}
		{#key orgId}<PeopleSection {system} />{/key}
	{/if}
</div>

<style>
	.page {
		flex: 1;
		min-width: 0;
		overflow: auto;
		/* PeopleSection (.p-settings) pads itself; the page only adds room below. */
		padding: 0 0 24px;
		display: flex;
		flex-direction: column;
		gap: 0;
		max-width: 920px;
		width: 100%;
		margin: 0 auto;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 10px;
		min-width: 0;
		padding: 24px 24px 0;
	}
	@media (max-width: 600px) {
		.head {
			padding: 16px 16px 0;
		}
		.page :global(.p-settings) {
			padding-inline: 16px;
		}
	}
	.head h1 {
		margin: 0;
		font-size: var(--text-xl);
		font-weight: 600;
	}
</style>
