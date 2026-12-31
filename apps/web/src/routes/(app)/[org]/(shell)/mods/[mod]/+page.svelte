<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import ModDetail from "#lib/mods/page/ModDetail.svelte";
	import { ModRouteState } from "#lib/mods/page/mod-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	// One mod seen from the org's Mods (plan O32), in place. Mods are installed per project, so it is seen from one:
	// `?project=KEY`, else the last in scope, else the first. A `?project=` that is no project's key is a container
	// (a project's own mod, `ctr_…`), as the classic page had it.
	const shell = getShellState();
	const org = getOrgState();
	const asked = $derived(page.url.searchParams.get("project"));
	const project = $derived.by(() => {
		const projects = shell?.projects ?? [];
		const key = (asked && projects.some((p) => p.key === asked) ? asked : null) ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		return projects.find((p) => p.key === key) ?? projects[0] ?? null;
	});
	const container = $derived(asked && !(shell?.projects ?? []).some((p) => p.key === asked) ? asked : null);
	const route = new ModRouteState(page.params.org!, () => project, () => page.params.mod ?? "", () => container, () => page.url);
	$effect(() => route.follow());
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	pageChrome("mod", () => ({ title: route.model?.mod?.name ?? null }));
</script>

<svelte:head><title>{route.model?.mod?.name ?? "Mod"} · Mods · Yard</title></svelte:head>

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
{/if}
