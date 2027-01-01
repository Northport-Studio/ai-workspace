<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState, Select } from "@yard/shared/ui";
	import ModsPage from "#lib/mods/list/ModsPage.svelte";
	import { ModsRouteState } from "#lib/mods/list/mods-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// The org's Mods (plan O31): the org's and the person's mods. Mods are installed per project, so the list is seen
	// from one (`?project=KEY`, else the last in scope, else the first) with a switch to the others.
	const shell = getShellState();
	const org = getOrgState();
	const project = $derived.by(() => {
		const projects = shell?.projects ?? [];
		const key = page.url.searchParams.get("project") ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		return projects.find((p) => p.key === key) ?? projects[0] ?? null;
	});
	const mods = new ModsRouteState(page.params.org!, () => project, () => page.url);
	$effect(() => mods.follow());
	$effect(() => mods.followMake(() => canEdit));
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	const addHref = $derived(`/${page.params.org}/mods/add${project?.key ? `?project=${project.key}` : ""}`);
	const options = $derived((shell?.projects ?? []).filter((p) => p.key).map((p) => ({ value: p.key!, label: p.name })));
	function seeFrom(key: string) {
		const url = new URL(page.url.href);
		url.searchParams.set("project", key);
		url.searchParams.delete("mod");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}
</script>

<svelte:head><title>Mods · {org.org?.name ?? page.params.org} · Yard</title></svelte:head>

{#snippet switcher()}
	{#if options.length > 1 && project?.key}
		<Select size="sm" label="Seen from" value={project.key} {options} onchange={seeFrom} />
	{/if}
{/snippet}

{#if mods.list && project}
	<ModsPage
		list={mods.list}
		orgName={org.org?.name ?? page.params.org!}
		projectName={project.name}
		base={mods.base}

		{canEdit}
		selected={mods.selected}
		picked={!!mods.picked}
		{addHref}
		making={mods.making}
		canOrg={org.isAdmin}
		onmake={() => mods.startMaking()}
		onmakeclose={() => (mods.making = null)}
		onask={(text, how) => mods.startMaking(text, "", "workspace", how)}
		onchange={(mod, text, how) => mods.changeWithAi(mod, text, how)}
		oncopy={(mod) => void mods.copy(mod)}
		{switcher}
		onselect={(id) => mods.select(id)}
		oncatalog={() => void goto(addHref)}
	/>
{:else if shell && !shell.projects.length}
	<div class="p-main-body"><div class="p-pg"><EmptyState title="No projects yet" icon="puzzle" size="sm">Mods are added to a project. Make a project first.</EmptyState></div></div>
{/if}
