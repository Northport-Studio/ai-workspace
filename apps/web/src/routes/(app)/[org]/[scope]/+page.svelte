<script lang="ts">
	import { Count, Icon } from "@yard/shared/ui";
	import { PLACES } from "#lib/shell/places.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// The scope's Home (plan F37): its places, with what each has open.
	const shell = getShellState();
	const places = $derived(PLACES.filter((p) => p.id !== "home" && !shell?.frame.hiddenRail.includes(p.id)));
</script>

<svelte:head><title>{shell?.currentScope.name ?? "Home"} · Yard</title></svelte:head>

{#if shell}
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
