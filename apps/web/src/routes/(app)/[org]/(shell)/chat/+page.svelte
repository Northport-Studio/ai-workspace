<script lang="ts">
	import { page } from "$app/state";
	import PlaceFallback from "#lib/shell/PlaceFallback.svelte";
	import { placeById } from "#lib/shell/places.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// The org's Chat (plan F37): its page comes with the chat wave; meanwhile the way to it in the classic view.
	const shell = getShellState();
	const place = placeById("chat")!;
	const project = $derived(shell?.projects.find((p) => p.key === page.url.searchParams.get("project")) ?? null);
	const classic = $derived(project ? `/${page.params.org}/w/${project.slug}/chat?shell=old` : `/${page.params.org}?shell=old`);
</script>

<svelte:head><title>Chat · Yard</title></svelte:head>

<PlaceFallback {place} scopeName={project?.name ?? "All projects"} {classic} />
