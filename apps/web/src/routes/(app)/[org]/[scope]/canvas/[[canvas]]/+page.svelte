<script lang="ts">
	/*
	 * Canvas (A53): `/[org]/[scope]/canvas` is the project's main canvas, `canvas/<id>` one of its canvases (`main`
	 * is the main one) and `?view=list` lists them. The page makes the canvas system for the scope's project and hands
	 * it to `CanvasApp`.
	 */
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import CanvasApp from "#lib/canvas/CanvasApp.svelte";
	import { canvasPage, MAIN_CANVAS } from "#lib/canvas/canvas-page.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { goto } from "$app/navigation";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";

	const canvas = $derived(page.params.canvas || MAIN_CANVAS);

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const listing = $derived(page.url.searchParams.get("view") === "list");

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});

	const canvasState = canvasPage(() => ({
		org: page.params.org ?? null,
		project: project?.slug ?? null,
		user: auth.user ? { id: auth.user.id, name: auth.user.name, email: auth.user.email } : null,
		target: { sheet: canvas === MAIN_CANVAS ? null : canvas },
	}));

	const base = $derived(`/${page.params.org}/${scope}/canvas`);
	const href = (key: string) => (key === MAIN_CANVAS ? base : `${base}/${encodeURIComponent(key)}`);
</script>

<svelte:head><title>{listing ? "Canvases" : "Canvas"} · Yard</title></svelte:head>

<div class="canvas-route" data-canvas-route>
	{#if scopes.error}
		<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
	{:else if scopes.loaded && project === undefined}
		<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
	{:else if scopes.loaded && project === null}
		<EmptyState title="Pick a project" icon="layout-dashboard">Each project has its own canvases. Open a project to see them.</EmptyState>
	{:else}
		<CanvasApp page={canvasState} current={canvas} {href} {listing} listHref="{base}?view=list" phone={viewport.phone} narrow={viewport.narrow} />
		{#if canvasState.session}
			<!-- "Create spec →", "Write spec", "New project from this": the canvas asks the project to start work. -->
			<StartWorkDialog dialog={canvasState.session.startWork} />
		{/if}
		{#if !listing && project && viewRegistry.forSlot("canvas.block").length}
			<!-- The mods' canvas blocks (the `canvas.block` slot), under the open canvas; nothing without one. -->
			<div class="mod-blocks" data-canvas-mod-blocks>
				<SlotHost registry={viewRegistry} slot="canvas.block" workspaceId={project.id} context={{ project: project.id, entity: { kind: "canvas", id: canvas } }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
			</div>
		{/if}
	{/if}
</div>

<style>
	.canvas-route {
		height: 100%;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.canvas-route > :global(*) {
		flex: 1;
		min-height: 0;
	}
	.canvas-route > .mod-blocks {
		flex: none;
		max-height: 40%;
		overflow: auto;
		display: flex;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-top: 1px solid var(--line);
	}
</style>
