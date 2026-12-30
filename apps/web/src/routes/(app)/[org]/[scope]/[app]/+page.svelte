<script lang="ts">
	import { page } from "$app/state";
	import PlaceFallback from "#lib/shell/PlaceFallback.svelte";
	import { placeById } from "#lib/shell/places.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// A project app whose own page comes later in the rewrite (plan F37): the way to it in the classic view.
	const shell = getShellState();
	const place = $derived(placeById(page.params.app ?? ""));
	const classic = $derived(shell?.project ? `/${page.params.org}/w/${shell.project.slug}?shell=old` : `/${page.params.org}?shell=old`);
</script>

<svelte:head><title>{place?.label ?? "Yard"} · Yard</title></svelte:head>

{#if place}
	<PlaceFallback {place} scopeName={shell?.currentScope.name ?? page.params.scope ?? ""} {classic} />
{/if}
