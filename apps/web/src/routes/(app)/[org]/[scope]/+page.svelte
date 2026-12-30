<script lang="ts">
	import { page } from "$app/state";
	import { Count, Icon } from "@yard/shared/ui";
	import { PLACES } from "#lib/shell/places.ts";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";
	import OrgHome from "./OrgHome.svelte";
	import { OrgHomeState } from "./org-home.svelte.ts";

	// The scope's Home (plan F37): its places, with what each has open. All projects' Home is the org home (plan O2).
	const shell = getShellState();
	const places = $derived(PLACES.filter((p) => p.id !== "home" && !shell?.frame.hiddenRail.includes(p.id)));
	const orgHome = new OrgHomeState(page.params.org!);
	$effect(() => {
		if (page.params.scope === "all") void orgHome.load();
	});
</script>

<svelte:head><title>{page.params.scope === "all" ? (orgHome.home?.org.name ?? "Home") : (shell?.currentScope.name ?? "Home")} · Yard</title></svelte:head>

{#if page.params.scope === "all"}
	<OrgHome org={page.params.org!} home={orgHome.home} loading={orgHome.loading} error={orgHome.error} orderError={orgHome.orderError} hue={hueOf} onretry={() => void orgHome.load()} onmove={(id, before) => void orgHome.move(id, before)} />
{:else if shell}
	<div class="p-main-head">
		<div class="p-main-title">
			<span class={["p-pdot", shell.currentScope.hue === null ? "all" : `p-hue${shell.currentScope.hue}`]} aria-hidden="true"></span>
			{shell.currentScope.name}
		</div>
	</div>
	<div class="home">
		{#each places as place (place.id)}
			<a class="p-card place" href={shell.hrefOf(place.id)}>
				<Icon name={place.icon} class="p-i" />
				<span class="label">{place.label}</span>
				{#if place.count && shell.count(place.id)}<Count value={shell.count(place.id)} tone="muted" />{/if}
			</a>
		{/each}
	</div>
{/if}

<style>
	.home {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: var(--s3);
		padding: var(--s5);
	}
	.place {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
		color: var(--text);
		text-decoration: none;
	}
	.place:hover {
		background: var(--hover);
	}
	.label {
		flex: 1;
		font-weight: 500;
	}
</style>
