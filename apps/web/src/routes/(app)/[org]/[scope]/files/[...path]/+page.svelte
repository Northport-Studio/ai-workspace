<script lang="ts">
	/*
	 * Files (A6, A7, A8, A9, A12, A34): `/[org]/[scope]/files/<folder>` shows one folder of the scope's project as a
	 * list, a grid, columns or a canvas, with the inspector beside it; `files/~history` its commits and `files/~trash`
	 * its trash. With the `all` scope it lists the projects, each opening its own files. The page makes the systems
	 * (`#lib/files/*.svelte.ts`) and hands their fields to the stateless views.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";
	import { Modal, Segmented } from "@yard/shared/ui";
	import FileInspector from "#lib/files/FileInspector.svelte";
	import FilesCanvasView from "#lib/files/FilesCanvasView.svelte";
	import FilesCollection from "#lib/files/FilesCollection.svelte";
	import { recentFiles, starredFiles, trayFiles } from "#lib/files/collections.ts";
	import { tray } from "#lib/everything/tray.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import FilesColumns from "#lib/files/FilesColumns.svelte";
	import FilesGrid from "#lib/files/FilesGrid.svelte";
	import FilesPage from "#lib/files/FilesPage.svelte";
	import FilesTable from "#lib/files/FilesTable.svelte";
	import HistoryView from "#lib/files/HistoryView.svelte";
	import NewMenu, { type NewKind } from "#lib/files/NewMenu.svelte";
	import TrashView from "#lib/files/TrashView.svelte";
	import { ColumnsState } from "#lib/files/columns.svelte.ts";
	import { FolderState, type Notice } from "#lib/files/folder.svelte.ts";
	import { HistoryState } from "#lib/files/history.svelte.ts";
	import { visibleEntries } from "#lib/files/hidden.ts";
	import { FileInspectorState } from "#lib/files/inspector.svelte.ts";
	import { crumbsOf, filesHref, type FolderRow, parseFilesPath } from "#lib/files/listing.ts";
	import { parentOf } from "#lib/files/rename.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { ThumbsState } from "#lib/files/thumbs.svelte.ts";
	import { TrashState } from "#lib/files/trash.svelte.ts";
	import { FILES_VIEW_ITEMS, FilesViewState } from "#lib/files/view-mode.svelte.ts";
	import DocHistory from "#lib/library/DocHistory.svelte";
	import { DocHistoryState } from "#lib/library/doc-history.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { uploadFile } from "#lib/uploads.ts";

	const org = getOrgState();
	const panel = getPanelState();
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

	const shell = getShellState();
	const starredPaths = $derived(new Set(starredFiles(shell?.pins.pins ?? [], project?.id ?? "", () => "").map((row) => row.id)));
	const folder = new FolderState(projectId, () => folderPath, { notify, starred: () => starredPaths });
	// The top of the project, for the column's folders: read once per project.
	const root = new FolderState(projectId, () => "", { notify });
	const trash = new TrashState(projectId, { notify });
	const history = new HistoryState(projectId, { notify });
	const mode = new FilesViewState(projectId);
	const thumbs = new ThumbsState();
	const columns = new ColumnsState(projectId, () => folderPath, () => folder.showHidden);

	/** The inspector's entry: the one selected (several selected show their count). */
	const target = $derived.by((): FolderRow | null => {
		const ids = folder.selection.ids;
		return ids.length === 1 ? (folder.all.find((row) => row.path === ids[0]) ?? null) : null;
	});
	const inspector = new FileInspectorState(projectId, () => target, { notify });
	// All versions (A34), over the inspector's last five: the path whose history is open.
	let allVersionsOf = $state<string | null>(null);
	const allVersions = new DocHistoryState(projectId, () => allVersionsOf, { notify });

	const href = (to: string) => filesHref(slug, scope, to);
	// Recent, Starred and Tray (A14), folded in from Everything: each row opens the folder its file sits in.
	const collection = $derived.by(() => {
		if (!project) return [];
		if (view.view === "recent") return recentFiles(preferences.value.recent ?? [], project.id, href);
		if (view.view === "starred") return starredFiles(shell?.pins.pins ?? [], project.id, href);
		if (view.view === "tray") return trayFiles(tray.items, href);
		return [];
	});
	const trayCount = $derived(tray.items.filter((item) => item.kind === "file").length);
	const title = $derived(project ? project.name : "All projects");
	let uploadInput = $state<HTMLInputElement | null>(null);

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
	$effect(() => {
		if (!project || view.view !== "folder" || mode.mode !== "columns") return;
		void folderPath;
		void columns.load();
	});
	$effect(() => {
		void target?.path;
		void target?.mtimeMs;
		void inspector.load();
	});
	$effect(() => {
		if (allVersionsOf) void allVersions.load();
	});
	// The shell's right panel Inspector tab tells of the same entry (its props), while this page shows it.
	$effect(() => {
		if (!panel) return;
		const row = target;
		return panel.setObject(row ? { id: row.path, kind: row.bundle ? row.kind.toLowerCase() : "file", title: row.name, href: rowHref(row) ?? undefined, props: inspector.props, comments: false } : null);
	});

	const APP_OF: Record<string, string> = { item: "items", doc: "docs", proto: "prototypes", canvas: "canvas", flow: "automations", app: "apps", album: "photos" };

	/** A folder opens in place, a Yard object's bundle on its own page (by its kind's app), a file in the inspector (A9). */
	function rowHref(row: FolderRow): string | null {
		if (row.bundle) {
			const kind = kindOfBundleName(row.name);
			const app = kind ? APP_OF[kind] : null;
			const stem = kind ? row.name.slice(0, -BUNDLE_KINDS[kind].suffix.length) : row.name;
			return app ? `/${slug}/${scope}/${app}/${encodeURIComponent(stem)}` : null;
		}
		return row.dir ? href(row.path) : null;
	}

	function open(row: FolderRow) {
		const to = rowHref(row);
		if (to) void goto(to);
		else folder.select({ ids: [row.path], anchor: row.path, cursor: row.path });
	}

	/** New (A8): a Yard object opens its app to make one there, a folder is made here and named in place. */
	function onnew(kind: NewKind) {
		if (kind === "folder") void folder.newFolder();
		else if (kind === "upload") uploadInput?.click();
		else void goto(`/${slug}/${scope}/${APP_OF[kind]}?new=1&in=${encodeURIComponent(folderPath)}`);
	}

	/** Uploads land in `uploads/`, then move into the open folder. */
	async function upload(files: FileList | null) {
		const id = projectId();
		if (!id || !files?.length) return;
		const paths: string[] = [];
		for (const file of files) {
			try {
				paths.push((await uploadFile(id, file)).path);
			} catch (err) {
				notify(`${file.name} could not be uploaded: ${err instanceof Error ? err.message : String(err)}`, "error");
			}
		}
		if (!paths.length) return;
		if (paths.every((p) => parentOf(p) === folderPath)) await folder.load();
		else await folder.moveTo(folderPath, paths);
		notify(paths.length === 1 ? "Uploaded 1 file" : `Uploaded ${paths.length} files`);
	}

	async function copyPath(path: string) {
		try {
			await navigator.clipboard.writeText(path);
			notify("Copied the path");
		} catch {
			notify("The path could not be copied", "error");
		}
	}

	const SIDE_TITLES = { history: "History", trash: "Trash", recent: "Recent", starred: "Starred", tray: "Tray" } as const;
	const crumbs = $derived(view.view === "folder" ? crumbsOf(folderPath, href) : [{ label: "Files", href: href("") }, { label: SIDE_TITLES[view.view] }]);
	const topFolders = $derived(
		visibleEntries(root.all, folder.showHidden)
			.filter((row) => row.dir && !row.bundle)
			.map((row) => ({ name: row.name, href: href(row.path), active: view.view === "folder" && (folderPath === row.path || folderPath.startsWith(`${row.path}/`)), hidden: row.name.startsWith(".") })),
	);
	const projects = $derived(project === null ? scopes.projects.map((p) => ({ name: p.name, key: p.key ?? "", href: filesHref(slug, scopeOf(p), "") })) : []);
	const folderName = $derived(folderPath.split("/").pop() || (project?.name ?? "Files"));
	const thumb = (row: FolderRow) => thumbs.of(projectId(), row.path);
	const visible = (row: FolderRow) => thumbs.want(projectId(), row.path, row.name);

	function onkeydown(event: KeyboardEvent) {
		if (view.view !== "folder" || !project) return;
		const el = event.target as HTMLElement | null;
		const typing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
		const mod = event.metaKey || event.ctrlKey;
		// ⇧⌘. shows and hides dotfiles, as in the macOS Finder.
		if (event.key === "." && event.shiftKey && mod) {
			event.preventDefault();
			folder.toggleHidden();
		} else if (event.key.toLowerCase() === "n" && event.shiftKey && mod) {
			event.preventDefault();
			void folder.newFolder();
		} else if (event.key.toLowerCase() === "u" && mod && !event.shiftKey) {
			event.preventDefault();
			uploadInput?.click();
		} else if (typing) {
			return;
		} else if (event.key === "F2" && folder.selected.length === 1) {
			event.preventDefault();
			folder.startRename();
		} else if (mode.key(event)) {
			event.preventDefault();
		}
	}
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{view.view === "folder" ? "Files" : SIDE_TITLES[view.view]} · {title}</title></svelte:head>

{#snippet actions()}
	{#if project && view.view === "folder"}
		<Segmented items={FILES_VIEW_ITEMS} value={mode.mode} onchange={(value) => mode.set(value)} size="sm" role="radio" compact label="View" />
		<NewMenu folder={folderName} disabled={folder.busy} {onnew} />
		<input bind:this={uploadInput} type="file" multiple hidden onchange={(e) => void upload(e.currentTarget.files).then(() => (e.currentTarget.value = ""))} />
	{/if}
{/snippet}

{#snippet insp(onclose?: () => void)}
	<FileInspector
		row={inspector.row}
		count={folder.selected.length}
		kind={inspector.kind}
		url={inspector.url}
		text={inspector.text}
		props={inspector.props}
		copies={inspector.copies}
		copiesLoading={inspector.copiesLoading}
		copiesError={inspector.copiesError}
		versions={inspector.history.versions}
		versionsLoading={inspector.history.loading}
		versionsError={inspector.history.error}
		confirm={inspector.history.confirm}
		busy={inspector.history.busy || folder.busy}
		openHref={inspector.row ? rowHref(inspector.row) : null}
		onrename={() => folder.startRename(inspector.row?.path)}
		ontrash={() => inspector.row && void folder.trash([inspector.row.path]).then(() => trash.load())}
		oncopypath={() => inspector.row && void copyPath(inspector.row.path)}
		onhistory={() => (allVersionsOf = inspector.row?.path ?? null)}
		onrestore={(id) => inspector.history.askRestore(id)}
		onconfirm={() => void inspector.history.restore().then(() => folder.load())}
		oncancel={() => inspector.history.cancelRestore()}
		{onclose}
	/>
{/snippet}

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
	recentHref={project ? href("~recent") : null}
	starredHref={project ? href("~starred") : null}
	trayHref={project ? href("~tray") : null}
	{trayCount}
	{actions}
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
	{:else if view.view === "recent" || view.view === "starred" || view.view === "tray"}
		<FilesCollection kind={view.view} rows={collection} loading={view.view === "starred" && !shell?.pins.loaded} onremove={view.view === "tray" ? (row) => tray.remove({ kind: "file", id: row.id }) : undefined} />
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
	{:else if mode.mode === "columns"}
		<FilesColumns
			columns={columns.columns}
			name={folderName}
			rows={folder.rows}
			selection={folder.selection}
			renaming={folder.renaming}
			busy={folder.busy}
			loading={folder.loading}
			preview={target && !target.dir ? () => insp() : undefined}
			onselectionchange={(s) => folder.select(s)}
			onopen={open}
			onup={() => folderPath && void goto(href(parentOf(folderPath)))}
			onrename={(path) => folder.startRename(path)}
			onrenamecommit={(typed) => void folder.commitRename(typed)}
			onrenamecancel={() => folder.cancelRename()}
			onmove={(paths, to) => void folder.moveTo(to, paths).then(() => columns.refresh())}
		/>
	{:else}
		<div class="split" data-files-view={mode.mode}>
			<div class="main">
				{#if mode.mode === "grid"}
					<FilesGrid
						rows={folder.rows}
						selection={folder.selection}
						{thumb}
						renaming={folder.renaming}
						busy={folder.busy}
						onselectionchange={(s) => folder.select(s)}
						onopen={open}
						onvisible={visible}
						onrename={(path) => folder.startRename(path)}
						onrenamecommit={(typed) => void folder.commitRename(typed)}
						onrenamecancel={() => folder.cancelRename()}
						onmove={(paths, to) => void folder.moveTo(to, paths)}
					/>
				{:else if mode.mode === "canvas"}
					<FilesCanvasView rows={folder.rows} selection={folder.selection} {thumb} onselectionchange={(s) => folder.select(s)} onopen={open} onvisible={visible} />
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
						renaming={folder.renaming}
						onselectionchange={(s) => folder.select(s)}
						onsort={(key) => folder.setSort(key)}
						onfilter={(value) => folder.setFilter(value)}
						ontogglehidden={() => folder.toggleHidden()}
						ontrash={() => void folder.trash().then(() => trash.load())}
						onclear={() => folder.clearSelection()}
						onrenamecommit={(typed) => void folder.commitRename(typed)}
						onrenamecancel={() => folder.cancelRename()}
					/>
				{/if}
			</div>
			{#if folder.selected.length}
				{@render insp(() => folder.clearSelection())}
			{/if}
		</div>
	{/if}
</FilesPage>

{#if allVersionsOf}
	<Modal label="Version history" width={960} height={620} onclose={() => (allVersionsOf = null)}>
		<DocHistory
			title={allVersionsOf.split("/").pop() ?? allVersionsOf}
			versions={allVersions.versions}
			truncated={allVersions.truncated}
			loading={allVersions.loading}
			error={allVersions.error}
			outdated={allVersions.outdated}
			open={allVersions.open}
			content={allVersions.content}
			contentLoading={allVersions.contentLoading}
			contentError={allVersions.contentError}
			confirm={allVersions.confirm}
			busy={allVersions.busy}
			runHref={(run) => `/${slug}/${scope}/runs/${run}`}
			onpick={(id) => void allVersions.show(id)}
			onrestore={(id) => allVersions.askRestore(id)}
			onconfirm={() => void allVersions.restore().then(() => Promise.all([folder.load(), inspector.load()]))}
			oncancel={() => allVersions.cancelRestore()}
			onclose={() => (allVersionsOf = null)}
		/>
	</Modal>
{/if}

<style>
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		min-height: 0;
		height: 100%;
	}
	.split > :global(.p-inspector) {
		width: 320px;
		border-left: 1px solid var(--line);
	}
	.main {
		min-width: 0;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
	}
</style>
