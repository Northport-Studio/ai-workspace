<script lang="ts">
	/*
	 * Photos (A39, A42, §2.5): `/[org]/[scope]/photos` is one project's photos and videos (pick a project in the `all`
	 * scope). `?place=favourites|recent|deleted` and `?album=<id>` pick the column's place. The page makes the
	 * `PhotosState` and hands it to `PhotosPage`; Download saves the files, Link to issue copies their references,
	 * Ask Claude opens Ask with them. Guests see the albums shared with them only (the API says which).
	 */
	import { page } from "$app/state";
	import type { Photo } from "@yard/shared/contract";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import { saveFile } from "#lib/files/download.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import PhotosPage from "#lib/photos/PhotosPage.svelte";
	import { placeFromParams, placeQuery, PhotosState, type PhotosPlace } from "#lib/photos/photos.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const place = $derived(placeFromParams(page.url.searchParams));
	const base = $derived(`/${page.params.org}/${scope}/photos`);
	const role = $derived(org.org?.role ?? "viewer");
	const canEdit = $derived(role !== "viewer" && role !== "guest");

	const photos = new PhotosState(() => ({ project: project?.id ?? null, place }), { notify: (text, tone = "default", undo) => toasts.show(text, tone, undo ? { label: "Undo", run: undo } : undefined) });

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!project) return;
		void photos.loadAlbums();
	});
	$effect(() => {
		if (!project) return;
		void place;
		void photos.load();
	});

	const name = (p: Photo) => p.path.split("/").pop() || p.path;

	function download(list: Photo[]) {
		if (!project) return;
		for (const p of list) saveFile(rawFileUrl(project.id, { scope: "workspace" }, p.path), name(p));
	}

	async function linkToIssue(list: Photo[]) {
		const refs = list.map((p) => `[[file:${p.path}]]`).join("\n");
		if (await copyText(refs)) toasts.show(`Copied links to ${list.length === 1 ? "1 photo" : `${list.length} photos`}: paste them into the issue`);
		else toasts.show("The links could not be copied", "error");
	}

	async function ask(list: Photo[]) {
		await copyText(list.map((p) => p.path).join("\n"));
		commands.run("ask");
		toasts.show(`The paths of ${list.length === 1 ? "1 photo" : `${list.length} photos`} are copied: paste them into Ask`);
	}

	const open = (p: Photo) => project && window.open(rawFileUrl(project.id, { scope: "workspace" }, p.path), "_blank", "noopener");
</script>

{#if project}
	<PhotosPage
		{photos}
		projectName={project.name}
		placeHref={(p: PhotosPlace) => `${base}${placeQuery(p)}`}
		phone={viewport.phone}
		{canEdit}
		addHref={`/${page.params.org}/${scope}/files`}
		onopen={open}
		ondownload={download}
		onlinkissue={(list) => void linkToIssue(list)}
		onask={(list) => void ask(list)}
	/>
{:else}
	<PageShell title="Photos">
		{#if scopes.loaded && project === null}
			<EmptyState size="page" icon="images" title="Pick a project">Photos belong to a project's folder: pick one in the scope menu to see its photos.</EmptyState>
		{:else if scopes.loaded}
			<EmptyState size="page" icon="images" title="No such project">There is no project called {scope} here.</EmptyState>
		{/if}
	</PageShell>
{/if}
