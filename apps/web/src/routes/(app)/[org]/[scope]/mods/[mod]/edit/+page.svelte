<script lang="ts">
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import ModEditPage from "#lib/mods/editor/ModEditPage.svelte";
	import { MOD_EDITOR_MIN_WIDTH, ModEditRouteState } from "#lib/mods/editor/mod-edit-route.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// Make or change a mod with AI (plan O33), in a project: the chat with the agent, the files tree and Monaco, the
	// preview, the bus log, the drafts toolbar. `?ask=` is asked once in the mod's chat; `?from=` says where it was
	// suggested.
	const shell = getShellState();
	const org = getOrgState();
	const route = new ModEditRouteState({
		org: page.params.org!,
		project: () => shell?.projects.find((p) => p.key === page.params.scope) ?? null,
		modId: () => page.params.mod ?? "",
		user: () => ({ id: auth.user?.id ?? "", name: auth.user?.name || auth.user?.email || "You" }),
		orgAdmin: () => org.isAdmin,
		url: () => page.url,
	});
	$effect(() => route.follow());
	const canEdit = $derived(!!org.org && org.org.role !== "viewer");
	const title = $derived(route.systems?.editor.mod?.name ?? route.modId);
</script>

<svelte:head><title>Edit {title} · Mods · {route.project?.name ?? page.params.scope} · Yard</title></svelte:head>

{#if route.systems && route.hrefs}
	<ModEditPage
		systems={route.systems}
		modsHref={route.hrefs.mods}
		pageHref={route.hrefs.page}
		{canEdit}
		placeName={org.isAdmin ? (org.org?.name ?? "The org") : (route.project?.name ?? "The project")}
		origin={route.origin}
		phone={viewport.width < MOD_EDITOR_MIN_WIDTH}
		onask={(path) => route.askAbout(path)}
		ontest={() => route.test()}
	/>
{:else if shell && shell.projects.length}
	<div class="p-main-body"><div class="p-pg"><EmptyState title="No such project" icon="box" size="sm">There is no project {page.params.scope} in this org.</EmptyState></div></div>
{/if}
