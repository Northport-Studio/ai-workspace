<script lang="ts">
	import { page } from "$app/state";
	import ModEditPage from "#lib/mods/editor/ModEditPage.svelte";
	import { MOD_EDITOR_MIN_WIDTH, ModEditRouteState } from "#lib/mods/editor/mod-edit-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// Make or change a mod with AI (plan O33), seen from the org's Mods. Mods are installed per project, so it is
	// edited from one: `?project=KEY`, else the last in scope, else the first.
	const shell = getShellState();
	const org = getOrgState();
	const asked = $derived(page.url.searchParams.get("project"));
	const project = $derived.by(() => {
		const projects = shell?.projects ?? [];
		const key = (asked && projects.some((p) => p.key === asked) ? asked : null) ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		return projects.find((p) => p.key === key) ?? projects[0] ?? null;
	});
	const route = new ModEditRouteState({
		org: page.params.org!,
		project: () => project,
		modId: () => page.params.mod ?? "",
		user: () => ({ id: auth.user?.id ?? "", name: auth.user?.name || auth.user?.email || "You" }),
		orgAdmin: () => org.isAdmin,
		url: () => page.url,
	});
	$effect(() => route.follow());
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	const title = $derived(route.systems?.editor.mod?.name ?? route.modId);
</script>

<svelte:head><title>Edit {title} · Mods · Yard</title></svelte:head>

{#if route.systems && route.hrefs}
	<ModEditPage
		systems={route.systems}
		modsHref={`/${page.params.org}/mods`}
		pageHref={`/${page.params.org}/mods/${route.modId}${project?.key ? `?project=${project.key}` : ""}`}
		{canEdit}
		placeName={org.isAdmin ? (org.org?.name ?? "The org") : (project?.name ?? "The project")}
		origin={route.origin}
		phone={viewport.width < MOD_EDITOR_MIN_WIDTH}
		onask={(path) => route.askAbout(path)}
		ontest={() => route.test()}
	/>
{/if}
