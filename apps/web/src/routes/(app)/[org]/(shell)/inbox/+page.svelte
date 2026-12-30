<script lang="ts">
	import { page } from "$app/state";
	import PlaceFallback from "#lib/shell/PlaceFallback.svelte";
	import { placeById } from "#lib/shell/places.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// The org's Inbox (plan F37): its page comes with the inbox wave; meanwhile the way to it in the classic view.
	const shell = getShellState();
	const place = placeById("inbox")!;
	const project = $derived(shell?.projects.find((p) => p.key === page.url.searchParams.get("project")) ?? null);
	const classic = $derived(project ? `/${page.params.org}/w/${project.slug}/inbox?shell=old` : `/${page.params.org}?shell=old`);
</script>

<svelte:head><title>Inbox · Yard</title></svelte:head>

<PlaceFallback {place} scopeName={project?.name ?? "All projects"} {classic} />
