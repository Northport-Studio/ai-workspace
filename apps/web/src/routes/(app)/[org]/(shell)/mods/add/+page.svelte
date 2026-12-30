<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import AddMod from "#lib/mods/add/AddMod.svelte";
	import { AddModState } from "#lib/mods/add/add-mod.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// Add a mod from the org's Mods (plan O31): installed through a project (`?project=KEY`, else the last in scope,
	// else the first), for me, that project or the org.
	const shell = getShellState();
	const org = getOrgState();
	const project = $derived.by(() => {
		const projects = shell?.projects ?? [];
		const key = page.url.searchParams.get("project") ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		return projects.find((p) => p.key === key) ?? projects[0] ?? null;
	});
	const model = $derived(project ? new AddModState(project.id, null) : null);
	const modsHref = $derived(`/${page.params.org}/mods`);
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
</script>

<svelte:head><title>Add a mod · Mods · {org.org?.name ?? page.params.org} · Yard</title></svelte:head>

{#if model && project}
	<div class="p-main-body">
		<AddMod {model} {modsHref} {canEdit} ondone={() => void goto(project.key ? `${modsHref}?project=${project.key}` : modsHref)} oncopy={(id) => void goto(`/${page.params.org}/w/${project.slug}/mods/${id}/edit`)} />
	</div>
{/if}
