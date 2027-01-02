<script lang="ts">
	/*
	 * Photos (A39, A42, §2.5): `/[org]/[scope]/photos` is one project's photos and videos (pick a project in the `all`
	 * scope). `?place=favourites|recent|deleted` and `?album=<id>` pick the column's place. The page makes the
	 * `PhotosState` and hands it to `PhotosPage`; Download saves the files, Link to issue copies their references,
	 * Ask Claude opens Ask with them attached. Guests see the albums shared with them only (the API says which).
	 * A photo opens in the lightbox (A40, A41): `?photo=<id>` names it, so a link opens it.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import type { Photo } from "@yard/shared/contract";
	import { ConfirmDialog, EmptyState, PageShell } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import type { CommentMember } from "#lib/comments/thread-items.ts";
	import { filesApi } from "#lib/files/client.ts";
	import { saveFile } from "#lib/files/download.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { membersOf } from "#lib/library/doc-comments.svelte.ts";
	import Lightbox from "#lib/photos/Lightbox.svelte";
	import { LightboxState, photoName } from "#lib/photos/lightbox.svelte.ts";
	import PhotosPage, { type PhotoSource } from "#lib/photos/PhotosPage.svelte";
	import { deleteWarning, placeFromParams, placeQuery, PhotosState, type PhotosPlace } from "#lib/photos/photos.svelte.ts";
	import { BacklinkList } from "#lib/shell/chip/backlinks.svelte.ts";
	import { objectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const shell = getShellState();
	// Photos is off until it is switched on or the project has photos (Settings › Features): the page then says so.
	const off = $derived(!!shell?.frame.featuresOff.has("photos"));
	const settingsHref = $derived(scope === "all" ? `/${page.params.org}/settings/features` : `/${page.params.org}/${scope}/settings/features`);
	const project = $derived(off ? undefined : scopes.of(scope));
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

	const panel = getPanelState();

	/** Ask Claude (A41): Ask opens with the photos attached as file references, ready for "crop these", "caption them". */
	async function ask(list: Photo[]) {
		const refs = list.map((p) => `[[file:${p.path}]]`).join(" ");
		if (panel) {
			panel.askAbout(`${refs} `);
			return;
		}
		await copyText(refs);
		commands.run("ask");
		toasts.show(`The links to ${list.length === 1 ? "1 photo" : `${list.length} photos`} are copied: paste them into Ask`);
	}

	const lightbox = new LightboxState({ photos, project: () => project?.id ?? null, files: filesApi });
	$effect(() => () => lightbox.dispose());
	const wanted = $derived(page.url.searchParams.get("photo"));
	// The address leads (a shared link): once the photos are in, the lightbox follows `?photo=`.
	$effect(() => {
		const want = wanted;
		const loaded = photos.photos.some((p) => p.id === want);
		untrack(() => {
			if (!want) {
				if (lightbox.id) lightbox.close();
			} else if (want !== lightbox.id && loaded) lightbox.open(want);
		});
	});
	// Prev / Next and the filmstrip move `?photo=` with them; closing takes it away.
	$effect(() => {
		const id = lightbox.id;
		if (untrack(() => id === wanted)) return;
		const url = new URL(page.url.href);
		if (id) url.searchParams.set("photo", id);
		else url.searchParams.delete("photo");
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	});

	// ui-state: who can be @-mentioned in a photo's comments (the project's people), read once per project.
	let members = $state.raw<CommentMember[]>([]);
	$effect(() => {
		const id = project?.id;
		if (!id) return;
		void membersOf(id).then((list) => (members = list));
	});

	// ui-state: the photo the lightbox's Delete asked about.
	let deleting = $state<Photo | null>(null);

	async function share(p: Photo) {
		const url = new URL(page.url.href);
		url.searchParams.set("photo", p.id);
		if (await copyText(url.href)) toasts.show(`Copied a link to ${photoName(p)}`);
		else toasts.show("The link could not be copied", "error");
	}

	async function removeOne(p: Photo) {
		const at = lightbox.index;
		await photos.remove([p.id]);
		deleting = null;
		const next = lightbox.list[Math.min(at, lightbox.list.length - 1)];
		if (next) lightbox.open(next.id);
		else lightbox.close();
	}

	const open = (p: Photo) => lightbox.open(p.id);

	// Info's "Linked in N" and the Delete dialog's warning: what links to the open photo's object.
	const objectsCache = objectCache();
	const backlinks = new BacklinkList({ cache: objectsCache });
	$effect(() => {
		const [o, id] = [page.params.org, lightbox.id ? lightbox.comments.objectId : null];
		if (o && id) return backlinks.show(o, id);
	});
	const deleteNote = $derived.by(() => {
		if (!deleting || deleting.id !== lightbox.id) return null;
		const from = (backlinks.result?.backlinks ?? []).map((l) => l.object.key ?? l.object.title ?? "an item");
		return deleteWarning(lightbox.comments.threads.reduce((n, t) => n + t.comments.length, 0), from);
	});

	// ui-state: the machines with a copy of the project's folder (the column's Sources), read once per project.
	let sources = $state.raw<PhotoSource[]>([]);
	// The route asks for a path: any of the project's entries answers for the whole project, so the first photo's.
	const firstPath = $derived(photos.photos[0]?.path ?? null);
	$effect(() => {
		const id = project?.id;
		const path = firstPath;
		sources = [];
		if (!id || !path) return;
		filesApi
			.copies(id, path)
			.then((read) => (sources = read.copies.map((c) => ({ id: c.machineId, name: c.name, where: c.role === "runner_only" ? "remote" : c.role === "on_demand" ? "cloud" : "local" }))))
			.catch(() => {
				// No copies to tell of: the column leaves Sources out.
			});
	});

	const crumbs = $derived.by(() => {
		if (!project) return [];
		const list = [
			{ label: org.org?.name ?? page.params.org ?? "", href: `/${page.params.org}` },
			{ label: project.name, href: `/${page.params.org}/${scope}` },
			{ label: "Photos", href: base },
		];
		return photos.album || place !== "all" ? [...list, { label: photos.title }] : list;
	});

	async function sharePage() {
		if (await copyText(page.url.href)) toasts.show(`Copied a link to ${photos.title}`);
		else toasts.show("The link could not be copied", "error");
	}
</script>

{#if off}
	<PageShell title="Photos"><FeatureOff feature="photos" {settingsHref} icon="images" /></PageShell>
{:else if project}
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
		{crumbs}
		{sources}
		onsharepage={() => void sharePage()}
	/>
	<Lightbox
		lb={lightbox}
		{photos}
		{canEdit}
		phone={viewport.phone}
		{members}
		me={auth.user?.id}
		ondownload={(p) => download([p])}
		onshare={(p) => void share(p)}
		onask={(p) => void ask([p])}
		ondelete={(p) => (deleting = p)}
		links={backlinks.result}
		org={page.params.org}
		inProject={project.id}
		cache={objectsCache}
	/>
	{#if deleting}
		<ConfirmDialog
			title="Delete this photo?"
			body={`${photoName(deleting)} moves to Recently deleted. The file stays in the project for 30 days, and you can restore it until then.${deleteNote ? ` ${deleteNote}` : ""}`}
			confirmLabel="Delete"
			tone="danger"
			busy={photos.busy}
			onconfirm={() => deleting && void removeOne(deleting)}
			oncancel={() => (deleting = null)}
			data-dialog="photo-delete"
		/>
	{/if}
{:else}
	<PageShell title="Photos">
		{#if scopes.loaded && project === null}
			<EmptyState size="page" icon="images" title="Pick a project">Photos belong to a project's folder: pick one in the scope menu to see its photos.</EmptyState>
		{:else if scopes.loaded}
			<EmptyState size="page" icon="images" title="No such project">There is no project called {scope} here.</EmptyState>
		{/if}
	</PageShell>
{/if}
