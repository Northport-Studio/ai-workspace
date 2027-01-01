<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import PublishPage from "#lib/mods/publish/PublishPage.svelte";
	import { PublishPageState } from "#lib/mods/publish/publish-page.svelte.ts";
	import { modHrefs } from "#lib/mods/page/mod-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// Publish a project's mod to GitHub (plan O32), in place: the checklist, the GitHub target, the version, the
	// release. Logic: `#lib/mods/publish/publish-page.svelte.ts`.
	const shell = getShellState();
	const project = $derived(shell?.projects.find((p) => p.key === page.params.scope) ?? null);
	const modId = $derived(page.params.mod ?? "");
	const model = $derived(project ? new PublishPageState(project.id, modId, page.url.searchParams.get("project")) : null);
	const hrefs = $derived(project ? modHrefs(page.params.org!, project, modId) : null);
	$effect(() => void model?.load());
</script>

<svelte:head><title>Publish {model?.mod?.name ?? modId} · Mods · {project?.name ?? page.params.scope} · Yard</title></svelte:head>

{#if model && hrefs}
	<PublishPage {model} modsHref={hrefs.mods} editHref={hrefs.edit} ondone={() => void goto(hrefs.page)} />
{:else if shell && shell.projects.length}
	<div class="p-main-body"><div class="p-pg"><EmptyState title="No such project" icon="box" size="sm">There is no project {page.params.scope} in this org.</EmptyState></div></div>
{/if}
