<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import AddMod from "#lib/mods/add/AddMod.svelte";
	import { AddModState } from "#lib/mods/add/add-mod.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// Add a mod to a project (plan O31): find a published one or open a GitHub repo, pick its mods, install them.
	const shell = getShellState();
	const org = getOrgState();
	const project = $derived(shell?.projects.find((p) => p.key === page.params.scope) ?? null);
	const model = $derived(project ? new AddModState(project.id, null) : null);
	const modsHref = $derived(`/${page.params.org}/${page.params.scope}/mods`);
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
</script>

<svelte:head><title>Add a mod · Mods · {project?.name ?? page.params.scope} · Yard</title></svelte:head>

{#if model && project}
	<div class="p-main-body">
		<AddMod {model} {modsHref} {canEdit} ondone={() => void goto(modsHref)} oncopy={(id) => void goto(`/${page.params.org}/w/${project.slug}/mods/${id}/edit`)} />
	</div>
{/if}
