<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import PublishPage from "#lib/mods/publish/PublishPage.svelte";
	import { PublishPageState } from "#lib/mods/publish/publish-page.svelte.ts";
	import { modHrefs } from "#lib/mods/page/mod-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// Publish a mod from the org's Mods (plan O32), in place. It is seen from one project: `?project=KEY`, else the
	// last in scope, else the first; a `?project=` that is no project's key is a container (a project's own mod).
	const shell = getShellState();
	const asked = $derived(page.url.searchParams.get("project"));
	const project = $derived.by(() => {
		const projects = shell?.projects ?? [];
		const key = (asked && projects.some((p) => p.key === asked) ? asked : null) ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		return projects.find((p) => p.key === key) ?? projects[0] ?? null;
	});
	const container = $derived(asked && !(shell?.projects ?? []).some((p) => p.key === asked) ? asked : null);
	const modId = $derived(page.params.mod ?? "");
	const model = $derived(project ? new PublishPageState(project.id, modId, container) : null);
	const hrefs = $derived(project ? modHrefs(page.params.org!, project, modId) : null);
	$effect(() => void model?.load());
</script>

<svelte:head><title>Publish {model?.mod?.name ?? modId} · Mods · Yard</title></svelte:head>

{#if model && hrefs}
	<PublishPage {model} modsHref={hrefs.mods} editHref={hrefs.edit} ondone={() => void goto(hrefs.page)} />
{/if}
