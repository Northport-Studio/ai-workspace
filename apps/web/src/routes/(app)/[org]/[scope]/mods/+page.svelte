<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import ModsPage from "#lib/mods/list/ModsPage.svelte";
	import { ModsRouteState } from "#lib/mods/list/mods-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// A project's Mods (plan O31): every mod the project can see, with the panel for the one picked.
	const shell = getShellState();
	const org = getOrgState();
	const mods = new ModsRouteState(
		page.params.org!,
		() => shell?.projects.find((p) => p.key === page.params.scope) ?? null,
		() => page.url,
	);
	$effect(() => mods.follow());
	$effect(() => mods.followMake(() => canEdit));
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	const addHref = $derived(`/${page.params.org}/${page.params.scope}/mods/add`);
</script>

<svelte:head><title>Mods · {mods.project?.name ?? page.params.scope} · Yard</title></svelte:head>

{#if mods.list && mods.project}
	<ModsPage
		list={mods.list}
		orgName={org.org?.name ?? page.params.org!}
		projectName={mods.project.name}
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
		onselect={(id) => mods.select(id)}
		oncatalog={() => void goto(addHref)}
	/>
{:else if shell && shell.projects.length}
	<div class="p-main-body"><div class="p-pg"><EmptyState title="No such project" icon="box" size="sm">There is no project {page.params.scope} in this org.</EmptyState></div></div>
{/if}
