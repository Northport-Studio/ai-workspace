<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import ModDetail from "#lib/mods/page/ModDetail.svelte";
	import { ModRouteState } from "#lib/mods/page/mod-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// One mod of a project (plan O32), in place: the header, the draft banner, the ten tabs (`?tab=`). A project's own
	// mod is seen from its container (`?project=ctr_…`). The editor is still the classic page (O33).
	const shell = getShellState();
	const org = getOrgState();
	const route = new ModRouteState(
		page.params.org!,
		() => shell?.projects.find((p) => p.key === page.params.scope) ?? null,
		() => page.params.mod ?? "",
		() => page.url.searchParams.get("project"),
		() => page.url,
	);
	$effect(() => route.follow());
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	pageChrome("mod", () => ({ title: route.model?.mod?.name ?? null }));
</script>

<svelte:head><title>{route.model?.mod?.name ?? "Mod"} · Mods · {route.project?.name ?? page.params.scope} · Yard</title></svelte:head>

{#if route.model && route.hrefs}
	<ModDetail
		model={route.model}
		tab={route.tab}
		modsHref={route.hrefs.mods}
		editHref={route.editHref}
		draftEditHref={route.hrefs.edit}
		publishHref={route.hrefs.publish}
		canEditWorkspace={canEdit}
		onshow={(t) => route.show(t)}
		onedit={(href) => void goto(href)}
		onremove={() => void route.remove()}
	/>
{:else if shell && shell.projects.length}
	<div class="p-main-body"><div class="p-pg"><EmptyState title="No such project" icon="box" size="sm">There is no project {page.params.scope} in this org.</EmptyState></div></div>
{/if}
