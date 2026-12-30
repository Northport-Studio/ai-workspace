<script lang="ts">
	/*
	 * Files (A6, A12): `/[org]/[scope]/files/<folder>` lists one folder of the scope's project, `files/~history` its
	 * commits and `files/~trash` its trash. With the `all` scope it lists the projects, each opening its own files.
	 * The page makes the systems (`#lib/files/*.svelte.ts`) and hands their fields to the stateless views.
	 */
	import { page } from "$app/state";
	import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
	import FilesPage from "#lib/files/FilesPage.svelte";
	import FilesTable from "#lib/files/FilesTable.svelte";
	import HistoryView from "#lib/files/HistoryView.svelte";
	import TrashView from "#lib/files/TrashView.svelte";
	import { FolderState, type Notice } from "#lib/files/folder.svelte.ts";
	import { HistoryState } from "#lib/files/history.svelte.ts";
	import { visibleEntries } from "#lib/files/hidden.ts";
	import { crumbsOf, filesHref, type FolderRow, parseFilesPath } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { TrashState } from "#lib/files/trash.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const view = $derived(parseFilesPath(page.params.path));
	const folderPath = $derived(view.view === "folder" ? view.path : "");

	const notify: Notice = (text, tone = "default", undo) => {
		toasts.show(text, tone, undo ? { label: "Undo", run: undo, icon: "undo-2" } : undefined);
	};

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const projectId = () => project?.id ?? null;

	const folder = new FolderState(projectId, () => folderPath, { notify });
	// The top of the project, for the column's folders: read once per project.
	const root = new FolderState(projectId, () => "", { notify });
	const trash = new TrashState(projectId, { notify });
	const history = new HistoryState(projectId, { notify });

	const href = (to: string) => filesHref(slug, scope, to);
	const title = $derived(project ? project.name : "All projects");

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!project) return;
		void root.load();
		void trash.load();
	});
	$effect(() => {
		if (!project) return;
		if (view.view === "folder") {
			void folderPath;
			void folder.load();
		} else if (view.view === "history") void history.load();
	});

	/** A folder opens in place, a Yard object's bundle on its own page (by its kind's app), a file in the inspector (A9). */
	function rowHref(row: FolderRow): string | null {
		if (row.bundle) {
			const kind = kindOfBundleName(row.name);
			const app = kind ? { item: "items", doc: "docs", proto: "prototypes", canvas: "canvas", flow: "automations", app: "apps", album: "photos" }[kind] : null;
			const stem = kind ? row.name.slice(0, -BUNDLE_KINDS[kind].suffix.length) : row.name;
			return app ? `/${slug}/${scope}/${app}/${encodeURIComponent(stem)}` : null;
		}
		return row.dir ? href(row.path) : null;
	}

	const crumbs = $derived(view.view === "folder" ? crumbsOf(folderPath, href) : [{ label: "Files", href: href("") }, { label: view.view === "history" ? "History" : "Trash" }]);
	const topFolders = $derived(
		visibleEntries(root.all, folder.showHidden)
			.filter((row) => row.dir && !row.bundle)
			.map((row) => ({ name: row.name, href: href(row.path), active: view.view === "folder" && (folderPath === row.path || folderPath.startsWith(`${row.path}/`)), hidden: row.name.startsWith(".") })),
	);
	const projects = $derived(project === null ? scopes.projects.map((p) => ({ name: p.name, key: p.key ?? "", href: filesHref(slug, scopeOf(p), "") })) : []);

	function onkeydown(event: KeyboardEvent) {
		// ⇧⌘. shows and hides dotfiles, as in the macOS Finder.
		if (event.key === "." && event.shiftKey && (event.metaKey || event.ctrlKey) && view.view === "folder") {
			event.preventDefault();
			folder.toggleHidden();
		}
	}
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{view.view === "folder" ? "Files" : view.view === "history" ? "History" : "Trash"} · {title}</title></svelte:head>

<FilesPage
	{title}
	{crumbs}
	at={view.view}
	rootHref={project ? href("") : null}
	folders={topFolders}
	{projects}
	historyHref={project ? href("~history") : null}
	trashHref={project ? href("~trash") : null}
	trashCount={project && trash.loaded ? trash.entries.length : null}
>
	{#if project === undefined}
		<div class="p-empty">
			{#if scopes.error}
				<div class="p-empty-title">Projects could not be read</div>
				<div class="p-empty-text">{scopes.error}</div>
			{:else if scopes.loaded}
				<div class="p-empty-title">No project {scope}</div>
				<div class="p-empty-text">Its key may have changed. Pick a project from the column.</div>
			{/if}
		</div>
	{:else if project === null}
		<div class="p-empty">
			<div class="p-empty-title">Files live in projects</div>
			<div class="p-empty-text">Pick a project from the column to see its files, its history and its trash.</div>
		</div>
	{:else if view.view === "history"}
		<HistoryView
			commits={history.commits}
			open={history.open}
			diff={history.diff}
			diffLoading={history.diffLoading}
			diffError={history.diffError}
			loading={history.loading}
			loaded={history.loaded}
			error={history.error}
			busy={history.busy}
			confirm={history.confirm}
			runHref={(run) => `/${slug}/${scope}/runs/${run}`}
			onopen={(sha) => void history.show(sha)}
			onfile={(sha, path) => void history.show(sha, path)}
			onrevert={(sha, mode) => history.askRevert(sha, mode)}
			onconfirm={() => void history.confirmRevert()}
			oncancel={() => history.cancelRevert()}
		/>
	{:else if view.view === "trash"}
		<TrashView
			rows={trash.rows}
			selection={trash.selection}
			keptDays={trash.keptDays}
			loading={trash.loading}
			loaded={trash.loaded}
			busy={trash.busy}
			error={trash.error}
			confirm={trash.confirm}
			confirmReady={trash.confirmReady}
			onselectionchange={(s) => trash.select(s)}
			onrestore={(ids) => void trash.restore(ids).then(() => folder.load())}
			onpurge={(ids) => trash.askPurge(ids)}
			onempty={() => trash.askEmpty()}
			ontype={(text) => trash.typeConfirm(text)}
			onconfirm={() => void trash.confirmPurge()}
			oncancel={() => trash.cancelPurge()}
			onclear={() => trash.select({ ids: [], anchor: null, cursor: null })}
		/>
	{:else}
		<FilesTable
			rows={folder.rows}
			selection={folder.selection}
			sort={folder.sort}
			filter={folder.filter}
			showHidden={folder.showHidden}
			hidden={folder.hidden}
			loading={folder.loading}
			busy={folder.busy}
			error={folder.error}
			truncated={folder.listing?.truncated ?? false}
			empty={folder.empty}
			href={rowHref}
			onselectionchange={(s) => folder.select(s)}
			onsort={(key) => folder.setSort(key)}
			onfilter={(value) => folder.setFilter(value)}
			ontogglehidden={() => folder.toggleHidden()}
			ontrash={() => void folder.trash().then(() => trash.load())}
			onclear={() => folder.clearSelection()}
		/>
	{/if}
</FilesPage>
