<script lang="ts">
	/*
	 * Any address under a project the app has no route for (`/<org>/<KEY>/<page>…`): a mod's page, drawn by PageSlot
	 * (#lib/views/PageSlot.svelte) from the project's mods, so no mod needs a route of its own. With no mod on here, and
	 * none this build ships, that has a page at the address, it says so.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, EmptyState } from "@yard/shared/ui";
	import { getProjectMods } from "#lib/shell/project-mods.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { projectSession } from "#lib/state/project-session.svelte.ts";
	import PageSlot from "#lib/views/PageSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";

	const shell = getShellState();
	const mods = getProjectMods();
	const project = $derived(shell?.project ?? null);
	// The project's session, for what a mod's page opens in the app (its frame's tickets) and for a page that asks for it.
	const sessionState = projectSession(() => ({
		org: page.params.org ?? null,
		project: project?.slug ?? null,
		user: auth.user ? { id: auth.user.id, name: auth.user.name, email: auth.user.email } : null,
	}));
	const base = $derived(`/${page.params.org}/${page.params.scope}`);
	const path = $derived(`/${[page.params.app, page.params.rest].filter(Boolean).join("/")}`.replace(/(.)\/$/, "$1"));
</script>

<svelte:head><title>{page.params.app} · Yard</title></svelte:head>

{#snippet missing()}
	<div class="missing" data-no-page>
		<EmptyState size="page" icon="puzzle" title="No page here">
			No mod on in this project has a page at this address. A mod that had one may have been turned off or removed.
			{#snippet action()}
				<Button variant="primary" size="sm" href={base}>Home</Button>
				<Button size="sm" href={`${base}/mods`}>Mods</Button>
			{/snippet}
		</EmptyState>
	</div>
{/snippet}

{#if project}
	<PageSlot {path} loaded={!!mods?.loader?.loaded} {base} registry={viewRegistry} workspaceId={project.id} context={{ project, me: auth.user }} session={sessionState.session} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)}>
		{@render missing()}
	</PageSlot>
{:else}
	{@render missing()}
{/if}

<style>
	.missing {
		display: grid;
		place-items: center;
		min-height: 100%;
		padding: var(--s6);
	}
</style>
