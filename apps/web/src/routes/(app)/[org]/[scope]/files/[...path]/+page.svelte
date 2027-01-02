<script lang="ts">
	/*
	 * Files (A6, A7, A8, A9, A12, A34): `/[org]/[scope]/files/<folder>` shows one folder of the scope's project as a
	 * list, a grid or columns; `files/<file>?view` a file over the whole page and `?edit` the same file in the editor.
	 * The top shows the person's own files: items' folders are `files/~items`, clones `files/~repos`, and what Yard keeps
	 * for itself is behind the System folders switch (`organize.ts`). `~history` has its commits, `~trash` its trash.
	 * With the `all` scope it lists the projects, each opening its own files. The page makes the systems
	 * (`#lib/files/*.svelte.ts`; this page's own in `files-route.svelte.ts`) and hands their fields to the stateless
	 * views; its places and folder tree are the shell's sidebar.
	 */
	import { afterNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { formatBytes, plural } from "@yard/shared";
	import { Button, ContextMenu, type ContextMenuItem, DropTarget, EmptyState, Icon, IconButton, Palette, Segmented, type Selection } from "@yard/shared/ui";
	import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";
	import type { FolderEntry, MachineRow } from "@yard/shared/contract";
	import { tick, untrack } from "svelte";
	import { api, unwrap } from "#lib/api.ts";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import FilesEditor from "#lib/code/FilesEditor.svelte";
	import { editQuery } from "#lib/code/files-edit.ts";
	import { FilesEditState } from "#lib/code/files-edit.svelte.ts";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import ConflictView from "#lib/conflicts/ConflictView.svelte";
	import { keepLabel, revealLabel, thisMachine } from "#lib/desktop/this-machine.ts";
	import { tray } from "#lib/everything/tray.svelte.ts";
	import { syncFeedbackFileView } from "#lib/feedback/file-view.ts";
	import { FILES_ASK_SOURCE, filesAskChips } from "#lib/files/ask-feed.ts";
	import BulkBar from "#lib/files/BulkBar.svelte";
	import { FilesBulk } from "#lib/files/bulk.svelte.ts";
	import { filesApi } from "#lib/files/client.ts";
	import { pinnedPath, recentFiles, starKey, starredFiles, trayFiles, withRecent } from "#lib/files/collections.ts";
	import { ancestorsOf, ColumnsState } from "#lib/files/columns.svelte.ts";
	import ConflictsView from "#lib/files/ConflictsView.svelte";
	import { saveFile } from "#lib/files/download.ts";
	import { FileDrop } from "#lib/files/drop.svelte.ts";
	import { fileSlotContext } from "#lib/files/file-views.ts";
	import FileInspector from "#lib/files/FileInspector.svelte";
	import FilePicker from "#lib/files/FilePicker.svelte";
	import { APP_OF, copyPath, FilesConflicts, FileThreads, folderKey, MoveTo, rowLink, scrolledTo } from "#lib/files/files-route.svelte.ts";
	import FilesCollection from "#lib/files/FilesCollection.svelte";
	import FilesColumns from "#lib/files/FilesColumns.svelte";
	import FilesGrid from "#lib/files/FilesGrid.svelte";
	import FilesPage from "#lib/files/FilesPage.svelte";
	import FilesPlaces from "#lib/files/FilesPlaces.svelte";
	import FilesSidebar, { type SidebarFolder, type SidebarPlace } from "#lib/files/FilesSidebar.svelte";
	import FilesTable from "#lib/files/FilesTable.svelte";
	import FilesToolbar from "#lib/files/FilesToolbar.svelte";
	import FileVersionsModal from "#lib/files/FileVersionsModal.svelte";
	import FileViewer from "#lib/files/FileViewer.svelte";
	import { FileFind, FileSearch, type FindPlace } from "#lib/files/find.svelte.ts";
	import { FolderState, type Notice } from "#lib/files/folder.svelte.ts";
	import { visibleEntries } from "#lib/files/hidden.ts";
	import { HistoryState } from "#lib/files/history.svelte.ts";
	import HistoryView from "#lib/files/HistoryView.svelte";
	import { FileInspectorState } from "#lib/files/inspector.svelte.ts";
	import { ItemFoldersState } from "#lib/files/item-folders.svelte.ts";
	import { conflictOf, filesAsk, withoutParams } from "#lib/files/landing.ts";
	import { filesHref, type FolderRow, parseFilesPath, rowName, SIDE_TITLES, sortRows, toRow, viewHref } from "#lib/files/listing.ts";
	import { FolderListings } from "#lib/files/listings.svelte.ts";
	import { inYard, metaFileOf, storageRows } from "#lib/files/meta-file.ts";
	import NewMenu, { type NewKind } from "#lib/files/NewMenu.svelte";
	import { classify, itemOfPath, placeCrumbs, type Placeable } from "#lib/files/organize.ts";
	import { FolderPeek } from "#lib/files/peek.svelte.ts";
	import { insideSummary, treeRows } from "#lib/files/peek.ts";
	import { FileProvenance } from "#lib/files/provenance.svelte.ts";
	import QuickOpen from "#lib/files/QuickOpen.svelte";
	import { nameParts, parentOf, renameHint } from "#lib/files/rename.ts";
	import { folderMenu, rowMenu } from "#lib/files/row-menu.ts";
	import { projectOfScope, scopeOf } from "#lib/files/scope.ts";
	import SearchPanel from "#lib/files/SearchPanel.svelte";
	import { ProjectCopies } from "#lib/files/sync.svelte.ts";
	import { folderSync, keepChoices, keptHere, pinHolds, rowSync, syncStatus } from "#lib/files/sync.ts";
	import { ThumbsState } from "#lib/files/thumbs.svelte.ts";
	import { TrashState } from "#lib/files/trash.svelte.ts";
	import TrashView from "#lib/files/TrashView.svelte";
	import UploadProgress from "#lib/files/UploadProgress.svelte";
	import { FILES_VIEW_ITEMS, FilesViewState } from "#lib/files/view-mode.svelte.ts";
	import { FileViewerState, VIEWER_BYTES } from "#lib/files/viewer.svelte.ts";
	import { previews } from "#lib/files/preview.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { DocHistoryState } from "#lib/library/doc-history.svelte.ts";
	import { fileRef, insertIntoDoc } from "#lib/library/insert-into-doc.svelte.ts";
	import { branchesOf, FilesRepos, repoFolder, repoOfFolder } from "#lib/repos/files-repos.svelte.ts";
	import RepoInspector from "#lib/repos/RepoInspector.svelte";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getOpenPage } from "#lib/shell/panes/open-page.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { UploadQueue } from "#lib/uploads-queue.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";

	const org = getOrgState();
	const panel = getPanelState();
	const shell = getShellState();
	const openPage = getOpenPage() ?? ((to: string) => void goto(to));
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const view = $derived(parseFilesPath(page.params.path));
	const href = (to: string) => filesHref(slug, scope, to);

	// A file's own address: `?view` shows it, `?edit` (or `?ref=`, A24) opens it in the editor. Its folder stays read
	// behind it, for the files beside it and for the way back.
	const editAsk = $derived(editQuery(page.url.searchParams, page.url.hash));
	const addressed = $derived(view.view === "folder" ? view.path : "");
	const editing = $derived(editAsk.edit && !!addressed);
	const viewing = $derived(!editing && page.url.searchParams.has("view") && !!addressed);
	const filePath = $derived(editing || viewing ? addressed : null);
	const folderPath = $derived(filePath ? parentOf(filePath) : addressed);
	const inFolder = $derived(view.view === "folder" && !filePath);

	const notify: Notice = (text, tone = "default", undo) => {
		toasts.show(text, tone, undo ? { label: "Undo", run: undo, icon: "undo-2" } : undefined);
	};

	const project = $derived(projectOfScope(shell?.projects ?? [], scope));
	const projectId = () => project?.id ?? null;
	const title = $derived(project ? project.name : "All projects");

	// What has been read of the project's folders, and whose each of them is.
	const listings = new FolderListings();
	const top = $derived<FolderEntry[]>(listings.of(project?.id ?? null, "")?.entries ?? []);
	const itemFolders = new ItemFoldersState(projectId, () => top);
	const placeOf = (entry: Placeable) => classify(entry, { items: itemFolders.paths });
	$effect(() => {
		const id = project?.id;
		if (!id) return;
		untrack(() => {
			void listings.read(id, "").catch(() => null);
			void itemFolders.load();
		});
	});

	const starredPaths = $derived(new Set(starredFiles(shell?.pins.pins ?? [], project?.id ?? "", () => "").map((row) => row.id)));
	// This computer, in the desktop app's window: "Keep on this Mac" and Show in Finder are its (null on the web).
	const here = thisMachine();
	const copies = new ProjectCopies(projectId);
	$effect(() => {
		if (project && top.length) void copies.load(top[0]!.path);
	});
	/** Where the files are is worth a column only when that is more than one place. */
	const spread = $derived(copies.copies.length > 1 || copies.pins.length > 0);
	const sync = $derived(spread ? folderSync(copies.copies) : null);
	const syncOf = (path: string) => rowSync(path, copies.copies, copies.pins, here?.id ?? null);

	const folder = new FolderState(projectId, () => folderPath, { client: listings.client, cached: (id, path) => listings.of(id, path), placeOf, notify, starred: () => starredPaths, syncOf: (path) => syncOf(path)?.key ?? null });
	const trash = new TrashState(projectId, { notify, client: listings.client });
	const history = new HistoryState(projectId, { notify });
	const mode = new FilesViewState(projectId);
	const thumbs = new ThumbsState();
	const columns = new ColumnsState(projectId, () => folderPath, () => folder.showHidden, listings, placeOf);
	// Folders opened in place: in the list, and in the sidebar's tree.
	const peek = new FolderPeek(projectId, listings, placeOf);
	const tree = new FolderPeek(projectId, listings, placeOf);

	$effect(() => {
		if (!project || view.view !== "folder") return;
		void folderPath;
		untrack(() => void folder.load());
	});
	$effect(() => {
		if (project && view.view === "history") untrack(() => void history.load());
		if (project && view.view === "trash") untrack(() => void trash.load());
		if (project && view.view === "items") untrack(() => void itemFolders.load());
	});
	$effect(() => {
		if (!project || !inFolder || mode.mode !== "columns") return;
		void folderPath;
		untrack(() => void columns.load());
	});
	// The tree shows the way to the open folder; an item's folder and a clone have their own pages.
	$effect(() => {
		if (!project || view.view !== "folder" || !folderPath.includes("/")) return;
		if (folderPath.startsWith("repos/") || itemOfPath(itemFolders.folders, folderPath)) return;
		const way = ancestorsOf(folderPath).slice(1);
		untrack(() => tree.open(way, true));
	});

	/** The top without an item's folder flashing by: its rows wait for which folders are items'. */
	const waiting = $derived(folderPath === "" && !itemFolders.loaded);
	const rows = $derived(waiting ? [] : folder.rows);
	const listRows = $derived(treeRows(rows, peek.expanded, peek.children, folder.showHidden, folder.sort));
	const rowAt = (path: string): FolderRow | null => folder.all.find((row) => row.path === path) ?? peek.rowOf(path);

	// A file's address without `?view`, and a folder's with it: the folder above knows which of the two it is.
	$effect(() => {
		if (!project || view.view !== "folder" || editing || !addressed) return;
		const id = project.id;
		const at = addressed;
		const asFile = viewing;
		if (!asFile && (folder.loading || folder.turning || (!folder.error && !folder.empty))) return;
		void listings.once(id, parentOf(at)).then(
			(listing) => {
				const entry = listing.entries.find((e) => e.path === at);
				if (addressed !== at || viewing !== asFile || !entry || entry.dir !== asFile) return;
				void goto(asFile ? (rowHref(toRow(entry)) ?? href(at)) : viewHref(href(at)), { replace: true });
			},
			() => {},
		);
	});

	// The file open full width.
	const viewer = new FileViewerState(projectId, () => (viewing ? filePath : null), () => rows);
	$effect(() => {
		const id = project?.id;
		if (id && viewing) return untrack(() => previews.watch(id));
	});
	$effect(() => {
		void [viewer.url, viewer.version];
		untrack(() => void viewer.load());
	});
	// What was opened lately, for Recent, once the account's list is there to add to.
	$effect(() => {
		if (filePath || view.view === "recent") untrack(() => void preferences.load());
	});
	$effect(() => {
		const id = project?.id;
		const path = filePath;
		if (!id || !path || !preferences.loaded) return;
		untrack(() => preferences.update({ recent: withRecent(preferences.value.recent ?? [], path, id, new Date()) }));
	});
	/** The viewer was opened from this folder on this page: Back is the browser's, and nothing is added to its history. */
	let cameFrom = $state<string | null>(null); // ui-state: the folder the open file was opened from
	afterNavigate(({ from, to }) => {
		if (!to?.url.searchParams.has("view")) cameFrom = null;
		else if (from && !from.url.searchParams.has("view")) cameFrom = from.url.pathname.startsWith(href("")) ? from.url.pathname : null;
	});
	function closeViewer() {
		if (cameFrom) window.history.back();
		else void goto(href(folderPath));
	}
	/** The file before or after, in the place of this one, and selected in the folder for the way back. */
	function step(row: FolderRow | null) {
		if (!row) return;
		folder.select(one(row.path));
		void goto(viewHref(href(row.path)), { replace: true });
	}
	const one = (path: string): Selection => ({ ids: [path], anchor: path, cursor: path });

	// Where the folder was scrolled to: kept as it scrolls, put back when its rows are on screen again.
	let area = $state<HTMLElement | null>(null);
	const scroller = () => area?.querySelector<HTMLElement>(".files-table, [data-files-grid]") ?? null;
	function onscroll() {
		const el = scroller();
		if (el && project && !folder.turning) scrolledTo.set(project.id, folderPath, el.scrollTop);
	}
	$effect(() => {
		const id = project?.id;
		const at = folder.listing?.path;
		if (!area || !id || at === undefined || waiting || at !== folderPath) return;
		void mode.mode;
		untrack(() => {
			void tick().then(() => {
				const el = scroller();
				if (!el) return;
				el.scrollTop = scrolledTo.get(id, at);
				const cursor = folder.selection.cursor;
				if (cursor && folder.selected.length === 1) el.querySelector(`[data-id="${CSS.escape(cursor)}"], [data-files-tile="${CSS.escape(cursor)}"]`)?.scrollIntoView({ block: "nearest" });
			});
		});
	});

	/** Keep on this Mac, or let it go: the copies come back with the Keeps. */
	async function toggleKeep(path: string) {
		if (!here) return;
		const on = !keptHere(path, copies.pins, here.id);
		const refused = await copies.keep(here.id, path, on);
		notify(refused ?? (on ? `Keeping ${path.split("/").pop()} on this computer` : `${path.split("/").pop()} downloads when opened`), refused ? "error" : "default");
	}
	async function toggleKeepOn(machineId: string, path: string) {
		const on = !keptHere(path, copies.pins, machineId);
		const name = myMachines.find((m) => m.id === machineId)?.name ?? "that machine";
		const refused = await copies.keep(machineId, path, on);
		notify(refused ?? (on ? `Keeping ${path.split("/").pop()} downloaded on ${name}` : `${path.split("/").pop()} downloads when opened on ${name}`), refused ? "error" : "default");
	}
	/** Show in Finder: this computer's runner opens its file manager on the entry. */
	async function reveal(path: string) {
		if (!project || !here) return;
		try {
			await filesApi.reveal(project.id, { machineId: here.id, path });
		} catch (err) {
			notify(errorText(err), "error");
		}
	}

	/** The entry the selection names, one under an expanded folder too. */
	const target = $derived.by((): FolderRow | null => {
		const ids = folder.selection.ids;
		return inFolder && ids.length === 1 ? rowAt(ids[0]!) : null;
	});
	// What a file's details cost (its copies, its versions, its object and comments) is read only while they show.
	const detailed = $derived(mode.inspector || mode.mode === "columns" ? target : null);
	const inspector = new FileInspectorState(projectId, () => detailed, { notify });
	$effect(() => {
		void detailed?.path;
		void detailed?.mtimeMs;
		untrack(() => void inspector.load());
	});
	// On the web there is no "this Mac": Keep downloaded on picks one of the caller's computers (read once per org).
	let myMachines = $state.raw<MachineRow[]>([]);
	let machinesOf: string | null = null;
	$effect(() => {
		const id = org.org?.id;
		if (here || !id || !detailed || machinesOf === id) return;
		machinesOf = id;
		void unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org: id } } }))
			.then((r) => (myMachines = r.machines))
			.catch(() => (machinesOf = null));
	});
	// Insert into a doc: the file in the inspector into one of the project's docs, as a card (a picture as an image).
	const docTarget = $derived(fileRef(project?.id ?? null, inspector.row, inspector.kind === "image"));
	const insert = insertIntoDoc({
		target: () => docTarget,
		toast: (text, tone, action) => toasts.show(text, tone, action),
		open: (doc) => void goto(`/${slug}/${project?.key ?? scope}/docs/${encodeURIComponent(doc.id)}`),
	});
	// The mods' views for the entry (the `files.view` slot), under the inspector's comments; Feedback's own (core) while it is on.
	$effect(() => {
		const on = !shell?.frame.featuresOff.has("feedback");
		untrack(() => syncFeedbackFileView(on));
		return () => untrack(() => syncFeedbackFileView(false));
	});
	const slotContext = $derived(fileSlotContext(detailed, project?.id ?? null));
	// Recent, Starred and Tray select their tiles (A14); the selection is the page's, gone when the list changes.
	let collectionPick = $state<Selection>({ ids: [], anchor: null, cursor: null }); // ui-state: the tiles picked in a gathered list
	$effect(() => {
		void view.view;
		collectionPick = { ids: [], anchor: null, cursor: null };
	});
	const inList = $derived(view.view === "recent" || view.view === "starred" || view.view === "tray");
	// Ask looks at the open file, the selection, or the open folder (A15); in Recent, Starred and Tray at the tiles picked.
	$effect(() => {
		const picked = filePath ? [{ path: filePath, dir: false }] : inList ? collectionPick.ids.map((path) => ({ path, dir: false })) : folder.selected.map((path) => ({ path, dir: rowAt(path)?.dir ?? false }));
		const chips = view.view === "folder" ? filesAskChips(picked, folderPath || null) : inList ? filesAskChips(picked, null) : [];
		return untrack(() => askContext.set(FILES_ASK_SOURCE, chips));
	});
	// The selected file's object (F50): what its comments hang on, made the first time it is asked for; and where the
	// file came from and went (A9): its object's makers and the items it is attached to.
	const threads = new FileThreads(projectId, () => detailed);
	const fileComments = threads.comments;
	$effect(() => untrack(() => threads.start()));
	const fileObject = $derived(threads.object);
	const provenance = new FileProvenance(() => slug || null, () => fileObject, { made: () => !!detailed?.bundle });
	$effect(() => {
		void fileObject;
		untrack(() => void provenance.load());
	});
	const metaFile = $derived(detailed && !detailed.dir ? metaFileOf(detailed.path) : null);
	// All versions (A34), over the inspector's last five: the path whose history is open.
	let allVersionsOf = $state<string | null>(null);
	const allVersions = new DocHistoryState(projectId, () => allVersionsOf, { notify });
	$effect(() => {
		if (allVersionsOf) untrack(() => void allVersions.load());
	});
	// The shell's right panel Inspector tab tells of the same entry (its props), while this page shows it; its Comments tab the file's threads.
	$effect(() => {
		if (!panel) return;
		const row = detailed;
		return panel.setObject(row ? { id: fileObject ?? row.path, kind: row.bundle ? row.kind.toLowerCase() : "file", title: row.name, href: rowHref(row) ?? undefined, props: inspector.props, comments: !!fileObject } : null);
	});

	const editor = new FilesEditState(() => ({ workspaceId: project?.id ?? null, path: filePath ?? "", query: editAsk, phone: viewport.phone, canWrite: true }), { notify });
	$effect(() => {
		if (!project || !editing) return;
		void [project.id, filePath, editAsk.ref, viewport.phone];
		untrack(() => void editor.load());
	});
	const switchHref = $derived(`${href(filePath ?? "")}?edit${editor.target.root.scope !== "repo" && editor.branch ? `&ref=${encodeURIComponent(editor.branch)}` : ""}`);

	// The project's open conflicts, kept current from its channel: `~conflicts` lists them, the sidebar shows them while
	// any wait. Conflict mode (A23): `files/…?conflict=<id>` settles that conflict in the three-way view instead of the
	// folder; `~conflicts?id=<id>` (where the old `/conflicts?id=` lands) opens it from the list.
	const conflictId = $derived(conflictOf(page.url.searchParams, view.view === "conflicts"));
	const closeConflict = () => void goto(withoutParams(page.url, ["conflict", "id"]), { replace: true, reset: false });
	const conflictsOf = new FilesConflicts(projectId, () => conflictId, (keptAs) => {
		notify(keptAs ? `Kept both. The incoming version is ${keptAs}, saved to history.` : "Conflict resolved and saved to history");
		closeConflict();
		void folder.load();
	});
	$effect(() => untrack(() => conflictsOf.start()));
	const conflicts = $derived(conflictsOf.state);
	const conflictList = $derived(conflictsOf.list);
	const conflict = $derived(conflictsOf.review);

	// Recent, Starred and Tray (A14), folded in from Everything.
	const collection = $derived.by(() => {
		if (!project) return [];
		if (view.view === "recent") return recentFiles(preferences.value.recent ?? [], project.id, href);
		if (view.view === "starred") return starredFiles(shell?.pins.pins ?? [], project.id, href);
		if (view.view === "tray") return trayFiles(tray.items, href);
		return [];
	});
	const trayCount = $derived(tray.items.filter((item) => item.kind === "file").length);

	// Uploads (A11): a queue with progress, Cancel and Retry; what arrives moves into the open folder.
	let uploadInput = $state<HTMLInputElement | null>(null);
	const uploads = new UploadQueue();
	const drop = new FileDrop(
		(files) => upload(files),
		() => !!project && inFolder,
	);
	const bulk = new FilesBulk(projectId, { client: listings.client, notify, urlOf: (id, path) => rawFileUrl(id, { scope: "workspace" }, path) });

	// Repositories in Files (A13): each a folder `repos/<slug>`; the open one's inspector has its ref picker. Read where
	// they show: on their page, inside one, and for ⌘O and ⌘⇧F, which look in them too.
	const repos = new FilesRepos(projectId, { notify });
	const inRepos = $derived(view.view === "repos" || folderPath === "repos" || folderPath.startsWith("repos/"));
	let reposFor = $state<string | null>(null);
	async function needRepos() {
		const id = projectId();
		if (!id || reposFor === id) return;
		reposFor = id;
		await repos.load();
	}
	$effect(() => {
		if (project && inRepos) untrack(() => void needRepos());
	});
	const myRepos = $derived(reposFor === project?.id ? repos.repos : []);
	const openRepo = $derived(inFolder ? repoOfFolder(myRepos, folderPath) : null);
	$effect(() => {
		if (openRepo && mode.inspector) void repos.loadBranches(openRepo.repo.id);
	});
	const places = $derived<FindPlace[]>([{ scope: "workspace" }, ...myRepos.filter((r) => r.status === "ready").map((r) => ({ scope: "repo" as const, repo: r.repo.slug, name: r.repo.slug }))]);

	// ⌘O finds a file by name, ⌘⇧F searches in them (A13).
	const find = new FileFind(projectId, () => places);
	const search = new FileSearch(projectId);
	const placePath = (place: FindPlace, path: string) => (place.scope === "repo" ? `${repoFolder(place.repo)}/${path}` : path);
	async function showFind() {
		void find.show();
		await needRepos();
		if (find.open) void find.load();
	}
	function openFound(place: FindPlace, path: string, line?: number) {
		find.close();
		search.close();
		const full = href(placePath(place, path));
		void goto(line ? `${full}?edit#L${line}` : viewHref(full));
	}
	function findIn(place?: FindPlace) {
		void needRepos();
		if (place) search.setPlace(place);
		search.show();
	}
	// An address's ask (A77, `#lib/files/landing.ts`): `?kind=&q=` fill the filter bar, `?q=` on the top searches the
	// contents. Applied once the folder is there (opening one starts its filter over), then taken out of the address.
	$effect(() => {
		if (!project || !inFolder || folder.turning || !folder.listing) return;
		const ask = filesAsk(page.url.searchParams, folderPath);
		if (!ask.used.length) return;
		untrack(() => {
			if (ask.filter !== null) folder.setFilter(ask.filter);
			if (ask.search !== null) {
				search.show();
				search.type(ask.search);
			}
			void goto(withoutParams(page.url, ask.used), { replace: true, reset: false });
		});
	});
	$effect(() => {
		if (!project) return;
		return untrack(() => {
			const off = [commands.provide("palette.files", () => void showFind()), commands.provide("files.search", () => findIn())];
			return () => off.forEach((f) => f());
		});
	});

	/** A folder opens in place, a Yard object's bundle on its own page (by its kind's app), a file full width. */
	const rowHref = (row: FolderRow): string | null => rowLink(row, slug, scope, href);
	function open(row: FolderRow) {
		const to = rowHref(row);
		if (!row.dir && rowAt(row.path)) folder.select(one(row.path));
		if (to) void goto(to);
	}

	/** New (A8): a Yard object opens its app to make one there, a folder is made here and named in place. */
	function onnew(kind: NewKind) {
		if (kind === "folder") void folder.newFolder();
		else if (kind === "upload") uploadInput?.click();
		else if (kind === "repo") void goto(`/${slug}/${scope}/settings/repos`);
		else void goto(`/${slug}/${scope}/${APP_OF[kind]}?new=1&in=${encodeURIComponent(folderPath)}`);
	}

	/** Uploads land in `uploads/`, then move into the folder that was open when they started. */
	function upload(files: FileList | readonly File[] | null) {
		const id = projectId();
		if (!id || !files?.length) return;
		const into = folderPath;
		uploads.add(id, [...files], async (paths) => {
			if (!paths.length) return;
			if (paths.every((p) => parentOf(p) === into)) await folder.load();
			else await folder.moveTo(into, paths);
			find.stale();
			notify(`Uploaded ${plural(paths.length, "file")}`);
		});
	}

	const moving = new MoveTo(
		projectId,
		() => top.filter((e) => e.dir).flatMap((e) => [e.path, ...(e.inside?.names ?? []).filter((n) => n.endsWith("/")).map((n) => `${e.path}/${n.slice(0, -1)}`)]),
		(path) => path.split("/").some((part) => part.startsWith(".") || /\.(item|ydoc|yproto|ycanvas|flow|app|yalbum|yexample)$/.test(part)) || (!!path && top.some((e) => e.name === path.split("/")[0] && !["own", "shared"].includes(placeOf(e).kind))),
	);
	async function moveTo(paths: readonly string[], to: string) {
		if (await folder.moveTo(to, [...paths])) find.stale();
	}

	async function toggleStar(path: string) {
		const pins = shell?.pins;
		if (!project || !pins || !org.org) return;
		const pin = pins.pins.find((p) => p.projectId === project.id && pinnedPath(p.entityKey) === path);
		try {
			if (pin) await pins.unpin(pin.id);
			else {
				await unwrap(api.POST("/v1/orgs/{org}/pins", { params: { path: { org: org.org.id } }, body: { entityKey: starKey(path), projectId: project.id } }));
				await pins.load();
			}
			notify(pin ? `Took the star off ${path.split("/").pop()}` : `Starred ${path.split("/").pop()}`);
		} catch (err) {
			notify(errorText(err), "error");
		}
	}
	const copyLink = (to: string) =>
		void writeText(new URL(to, page.url.href).href).then(
			() => notify("Link copied"),
			() => notify("The link could not be copied", "error"),
		);
	function download(picked: readonly FolderRow[]) {
		const id = projectId();
		const [row] = picked;
		if (!id || !row) return;
		if (picked.length === 1 && !row.dir) saveFile(rawFileUrl(id, { scope: "workspace" }, row.path), row.name);
		else void bulk.download(picked, parentOf(row.path), folderName);
	}

	const placeTop = $derived(folderPath === "" || itemFolders.paths.has(folderPath));
	const hiddenLabel = $derived(placeTop ? "System folders" : "Hidden files");

	// The right-click menu: what it is about is the row under the pointer, or everything selected when that row is.
	let aimed = $state.raw<FolderRow[]>([]); // ui-state: the rows the open menu acts on
	function aim(event: MouseEvent) {
		const el = (event.target as Element | null)?.closest?.("[data-id], [data-files-tile], [data-files-col-row], [data-files-collection-tile]");
		const path = el && (el.getAttribute("data-id") ?? el.getAttribute("data-files-tile") ?? el.getAttribute("data-files-col-row") ?? el.getAttribute("data-files-collection-tile"));
		if (!path) return void (aimed = []);
		if (inList) {
			const ids = collectionPick.ids.includes(path) ? collectionPick.ids : [path];
			collectionPick = ids === collectionPick.ids ? collectionPick : one(path);
			aimed = ids.map((id) => toRow({ path: id, name: id.split("/").pop()!, dir: false, size: 0, mtimeMs: 0 }));
			return;
		}
		const mine = rowAt(path);
		if (mine && !folder.selected.includes(path)) folder.select(one(path));
		aimed = mine ? folder.selected.flatMap((id) => rowAt(id) ?? []) : columns.columns.flatMap((c) => c.rows.filter((row) => row.path === path));
	}
	/** The menu key opens it on the selection. */
	function aimKey(event: KeyboardEvent) {
		if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) aimed = folder.selected.flatMap((id) => rowAt(id) ?? []);
	}
	const menu = $derived<ContextMenuItem[]>(
		aimed.length
			? rowMenu(aimed, { starred: starredPaths.has(aimed[0]!.path), opens: !!rowHref(aimed[0]!), reveal: here ? revealLabel(here) : null, busy: folder.busy || !!bulk.busy, renames: folder.all.some((row) => row.path === aimed[0]!.path) })
			: inFolder
				? folderMenu({ showHidden: folder.showHidden, hidden: hiddenLabel, busy: folder.busy })
				: [],
	);
	function act(id: string, picked: readonly FolderRow[] = aimed) {
		const paths = picked.map((row) => row.path);
		const [row] = picked;
		if (id === "new-folder") return void folder.newFolder();
		if (id === "upload") return uploadInput?.click();
		if (id === "hidden") return folder.toggleHidden();
		if (id === "select-all") return folder.select({ ids: rows.map((r) => r.path), anchor: rows[0]?.path ?? null, cursor: rows[0]?.path ?? null });
		if (id === "copy-folder-link") return copyLink(href(folderPath));
		if (!row) return;
		const to = rowHref(row);
		if (id === "open") open(row);
		else if (id === "open-tab" && to) openPage(to, "tab");
		else if (id === "open-side" && to) openPage(to, "right");
		else if (id === "open-browser" && to) window.open(to, "_blank", "noopener");
		else if (id === "edit") void goto(`${href(row.path)}?edit`);
		else if (id === "rename") folder.startRename(row.path);
		else if (id === "move") void moving.ask(paths);
		else if (id === "attach") bulk.chooseItem(paths);
		else if (id === "ask") panel?.ask();
		else if (id === "star") void toggleStar(row.path);
		else if (id === "download") download(picked);
		else if (id === "copy" || id === "copy-path") void (paths.length > 1 ? bulk.copyPaths(paths) : copyPath(row.path, notify));
		else if (id === "copy-link" && to) copyLink(to);
		else if (id === "reveal") void reveal(row.path);
		else if (id === "details") mode.setInspector(true);
		else if (id === "trash") void folder.trash(paths).then(() => find.stale());
	}
	/** The bar over two or more selected (A11). */
	const onbulk = (action: string) => act(action, folder.selected.flatMap((path) => rowAt(path) ?? []));

	const crumbs = $derived.by(() => {
		if (view.view !== "folder") return [{ label: "Files", href: href("") }, { label: SIDE_TITLES[view.view] }];
		return placeCrumbs(addressed, itemFolders.folders, href);
	});
	const folderName = $derived(crumbs.at(filePath ? -2 : -1)?.label === "Files" ? title : (crumbs.at(filePath ? -2 : -1)?.label ?? title));

	// The sidebar: the places, then the project's folders as deep as they are open.
	const openItems = $derived(itemFolders.folders.filter((f) => f.open).length);
	const inItem = $derived(view.view === "folder" ? itemOfPath(itemFolders.folders, folderPath) : null);
	const at = $derived(inItem ? "items" : inRepos ? "repos" : view.view);
	const sidePlaces = $derived.by((): SidebarPlace[] => {
		if (!project) return [];
		return [
			{ at: "folder", label: "All files", icon: "folder-open", href: href("") },
			{ at: "recent", label: "Recent", icon: "clock", href: href("~recent") },
			{ at: "starred", label: "Starred", icon: "star", href: href("~starred") },
			{ at: "items", label: "Items", icon: "circle-dot", href: href("~items"), count: openItems },
			{ at: "repos", label: "Repositories", icon: "git-branch", href: href("~repos") },
			...(trayCount || view.view === "tray" ? [{ at: "tray", label: "Tray", icon: "inbox", href: href("~tray"), count: trayCount } as const] : []),
			...(conflictList.length || view.view === "conflicts" ? [{ at: "conflicts", label: "Conflicts", icon: "git-merge", href: href("~conflicts"), count: conflictList.length, strong: true } as const] : []),
			{ at: "history", label: "History", icon: "history", href: href("~history") },
			{ at: "trash", label: "Trash", icon: "trash-2", href: href("~trash") },
		];
	});
	const sideFolders = $derived.by((): SidebarFolder[] => {
		if (!project || !itemFolders.loaded) return [];
		const out: SidebarFolder[] = [];
		const walk = (level: readonly FolderRow[], depth: number) => {
			for (const row of sortRows(visibleEntries(level, folder.showHidden), { key: "name", dir: "asc" })) {
				if (!row.dir || row.bundle) continue;
				const isOpen = tree.expanded.has(row.path);
				out.push({ path: row.path, name: rowName(row), href: href(row.path), depth, parent: !!row.inside?.names.some((n) => n.endsWith("/") && !n.startsWith(".")), open: isOpen, active: view.view === "folder" && folderPath === row.path, muted: row.place?.kind === "system" || row.place?.kind === "dot" });
				if (isOpen) walk(tree.rows(row.path) ?? [], depth + 1);
			}
		};
		walk(top.map((entry) => ({ ...toRow(entry), place: placeOf(entry) })), 0);
		return out;
	});
	const sideProjects = $derived(project === null ? (shell?.projects ?? []).map((p) => ({ name: p.name, key: p.key ?? "", href: filesHref(slug, scopeOf(p), "") })) : []);
	pageChrome("files", () => ({ side: viewport.phone ? null : side, title: filePath ? filePath.split("/").pop() : null }));

	const thumb = (row: FolderRow) => thumbs.of(projectId(), row.path);
	const visible = (row: FolderRow) => thumbs.want(projectId(), row.path, row.name);
	const repoBySlug = $derived(new Map(myRepos.map((r) => [repoFolder(r.repo.slug), r.branch])));
	const renamingHint = $derived.by(() => {
		const row = folder.renaming ? rowAt(folder.renaming.path) : null;
		return row ? renameHint(nameParts(row.name, row.dir)) : null;
	});
	const about = $derived(viewer.row ? [viewer.row.kind, formatBytes(viewer.row.size, "0 B")].join(" · ") : "");

	function onkeydown(event: KeyboardEvent) {
		if (!project || event.defaultPrevented) return;
		if (inFolder) return folderKey(event, folder, mode, () => uploadInput?.click());
		if (!viewing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
		const el = event.target as HTMLElement | null;
		// Keys belong to what has the focus: a player, a field, a menu or a dialog, text that scrolls sideways.
		if (el?.closest("input, textarea, select, video, audio, iframe, canvas, [contenteditable='true'], [role='menu'], [role='dialog'], [role='grid']")) return;
		if (event.key === "Escape") closeViewer();
		else if (event.key === "ArrowLeft") step(viewer.beside.prev);
		else if (event.key === "ArrowRight") step(viewer.beside.next);
		else return;
		event.preventDefault();
	}
</script>

<svelte:window {onkeydown} ondragenter={drop.window.dragenter} ondragleave={drop.window.dragleave} ondrop={drop.window.drop} ondragend={drop.window.dragend} />
<svelte:head><title>{filePath ? filePath.split("/").pop() : view.view === "folder" ? "Files" : SIDE_TITLES[view.view]} · {title}</title></svelte:head>

{#snippet side()}
	<FilesSidebar {title} places={sidePlaces} folders={sideFolders} projects={sideProjects} {at} ontoggle={(path) => tree.toggle(path)} onmove={(paths, to) => void moveTo(paths, to)} onattach={(paths) => bulk.chooseItem(paths)} />
{/snippet}

{#snippet actions()}
	{#if project && viewing && filePath}
		{@const to = viewHref(href(filePath))}
		{#if viewer.beside.total > 1 && viewer.beside.at >= 0}
			{#if !viewport.phone}<span class="p-c3 p-num" data-files-viewer-at>{viewer.beside.at + 1} of {viewer.beside.total}</span>{/if}
			<IconButton label="Previous file" shortcut="←" disabled={!viewer.beside.prev} onclick={() => step(viewer.beside.prev)} data-files-viewer-prev><Icon name="chevron-left" size="sm" /></IconButton>
			<IconButton label="Next file" shortcut="→" disabled={!viewer.beside.next} onclick={() => step(viewer.beside.next)} data-files-viewer-next><Icon name="chevron-right" size="sm" /></IconButton>
		{/if}
		{#if !viewport.phone}
			<IconButton label="Open in new tab" onclick={() => openPage(to, "tab")} data-files-viewer-tab><Icon name="plus" size="sm" /></IconButton>
			<IconButton label="Open in browser tab" onclick={() => window.open(to, "_blank", "noopener")} data-files-viewer-browser><Icon name="external-link" size="sm" /></IconButton>
		{/if}
		{#if viewer.text?.status === "ready"}<Button size="sm" icon="pencil" href="{href(filePath)}?edit">Edit</Button>{/if}
		<Button size="sm" icon="download" onclick={() => viewer.url && saveFile(viewer.url, viewer.name)}>Download</Button>
		<IconButton label="Close" shortcut="Esc" onclick={closeViewer} data-files-viewer-close><Icon name="x" size="sm" /></IconButton>
	{:else if project && inFolder}
		<Segmented items={FILES_VIEW_ITEMS} value={mode.mode} onchange={(value) => mode.set(value)} size="sm" role="radio" compact label="View" />
		<NewMenu folder={folderName} disabled={folder.busy} {onnew} />
		{#if !viewport.phone && mode.mode !== "columns"}
			<IconButton label="Inspector" toggle active={mode.inspector} onclick={() => mode.setInspector(!mode.inspector)} data-files-inspector-toggle><Icon name="panel-right" size="sm" /></IconButton>
		{/if}
		<input bind:this={uploadInput} type="file" multiple hidden onchange={(e) => {
			upload(e.currentTarget.files);
			e.currentTarget.value = "";
		}} />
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
		ontrash={() => inspector.row && void folder.trash([inspector.row.path])}
		oncopypath={() => inspector.row && void copyPath(inspector.row.path, notify)}
		onhistory={() => (allVersionsOf = inspector.row?.path ?? null)}
		onrestore={(id) => inspector.history.askRestore(id)}
		onconfirm={() => void inspector.history.restore().then(() => folder.load())}
		oncancel={() => inspector.history.cancelRestore()}
		{onclose}
		org={slug}
		madeBy={provenance.madeBy}
		attachedTo={provenance.attachedTo}
		meta={metaFile}
		rawHref={metaFile && inspector.row ? `${href(inspector.row.path)}?edit` : null}
		storage={inspector.row && inYard(inspector.row.path) ? storageRows(project?.key ?? project?.name ?? "project") : null}
		onattach={() => inspector.row && bulk.chooseItem([inspector.row.path])}
		keep={here && inspector.row ? { label: keepLabel(here), on: keptHere(inspector.row.path, copies.pins, here.id), busy: copies.keeping === inspector.row.path } : null}
		onkeep={() => inspector.row && void toggleKeep(inspector.row.path)}
		keepOn={!here && inspector.row ? { machines: keepChoices(myMachines, inspector.row.path, copies.pins), busy: copies.keeping === inspector.row.path } : null}
		onkeepon={(machineId) => inspector.row && void toggleKeepOn(machineId, inspector.row.path)}
		keptOn={inspector.row ? copies.pins.filter((p) => pinHolds(p.path, inspector.row!.path)).map((p) => p.machineId) : []}
		reveal={here ? revealLabel(here) : null}
		onreveal={() => inspector.row && void reveal(inspector.row.path)}
		insert={docTarget ? insert : null}
		comments={fileObject ? fileThreads : undefined}
		views={slotContext && viewRegistry.forSlot("files.view").length ? fileViews : undefined}
	/>
{/snippet}

{#snippet columnPreview()}{@render insp()}{/snippet}

{#snippet fileViews()}
	{#if slotContext}
		<SlotHost registry={viewRegistry} slot="files.view" workspaceId={project?.id ?? null} context={slotContext} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
	{/if}
{/snippet}

{#snippet fileThreads()}
	<ObjectCommentsView comments={fileComments.system} title={inspector.row?.name ?? ""} members={fileComments.members} me={auth.user?.id} canWrite={!!auth.user} onfromfiles={(key) => fileComments.fromFiles(key)} />
{/snippet}

{#snippet topEmpty()}
	{#if folderPath === ""}
		<EmptyState size="page" title="No files of your own yet" icon="folder-open">
			Files you upload or drop here show in this list. What an item works on is under Items.
			{#snippet action()}<Button size="sm" icon="upload" onclick={() => uploadInput?.click()}>Upload files</Button>{/snippet}
		</EmptyState>
	{:else if folder.hidden > 0}
		<EmptyState size="page" title="Nothing shown here" icon="eye-off">{plural(folder.hidden, "entry is", "entries are")} behind {hiddenLabel}.</EmptyState>
	{:else}
		<EmptyState size="page" title="This folder is empty" icon="folder-open">
			Drop files here or upload them. What an agent writes into this folder shows here too.
			{#snippet action()}<Button size="sm" icon="upload" onclick={() => uploadInput?.click()}>Upload files</Button>{/snippet}
		</EmptyState>
	{/if}
{/snippet}

<FilesPage {title} {crumbs} at={view.view} phone={viewport.phone} {side} {actions}>
	{#if project === undefined}
		{#if shell?.projectsLoaded}
			<EmptyState size="page" title="No project {scope}" icon="folder">Its key may have changed. Pick a project from the top of the sidebar.</EmptyState>
		{/if}
	{:else if project === null}
		<EmptyState size="page" title="Files live in projects" icon="folder">Pick a project from the sidebar to see its files, its history and its trash.</EmptyState>
	{:else if conflict}
		<section class="conflict-mode" data-files-conflict={conflict.id}>
			<div class="conflict-bar">
				<Button size="sm" variant="ghost" icon="arrow-left" onclick={closeConflict}>{view.view === "conflicts" ? "Back to conflicts" : "Back to files"}</Button>
			</div>
			{#key conflict}
				<ConflictView review={conflict} canEdit phone={viewport.phone} onasked={() => panel?.ask()} />
			{/key}
		</section>
	{:else if editing && filePath}
		<FilesEditor
			name={editor.name}
			path={filePath}
			status={editor.status}
			error={editor.error}
			text={editor.draft}
			readOnly={editor.readOnly}
			ref={editor.ref}
			sha={editor.sha}
			{switchHref}
			folderHref={href(folderPath)}
			line={editor.line}
			phone={viewport.phone}
			lines={editor.lines}
			dirty={editor.dirty}
			saving={editor.saving}
			onchange={(text) => editor.edit(text)}
			onsave={() => void editor.save()}
			onretry={() => void editor.load()}
		/>
	{:else if viewing && filePath}
		{#key filePath}
			<FileViewer name={viewer.name} kind={viewer.kind} src={viewer.src} text={viewer.text} model={viewer.model} blank={viewer.blank} missing={viewer.missing} {about} limit={formatBytes(VIEWER_BYTES)} folderHref={href(folderPath)} ondownload={() => viewer.url && saveFile(viewer.url, viewer.name)} onretry={() => void viewer.load(true)} />
		{/key}
	{:else if view.view === "items" || view.view === "repos"}
		<FilesPlaces
			kind={view.view}
			items={itemFolders.folders}
			repos={myRepos.map((r) => ({ name: r.repo.slug, href: href(repoFolder(r.repo.slug)), branch: r.branch, ready: r.status === "ready" }))}
			loading={view.view === "items" ? !itemFolders.loaded : !repos.loaded || reposFor !== project.id}
			error={view.view === "items" ? itemFolders.error : repos.error}
			{href}
			itemHref={(key) => `/${slug}/${scope}/items/${encodeURIComponent(key)}`}
			settingsHref="/{slug}/{scope}/settings/repos"
		/>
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
			onrevert={(sha, how) => history.askRevert(sha, how)}
			onconfirm={() => void history.confirmRevert()}
			oncancel={() => history.cancelRevert()}
		/>
	{:else if view.view === "conflicts"}
		<ConflictsView rows={conflictList} href={(id) => `${href("~conflicts")}?id=${encodeURIComponent(id)}`} loading={!conflicts?.loaded} error={conflicts?.error ?? null} />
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
			onrestore={(ids) => void trash.restore(ids)}
			onpurge={(ids) => trash.askPurge(ids)}
			onempty={() => trash.askEmpty()}
			ontype={(text) => trash.typeConfirm(text)}
			onconfirm={() => void trash.confirmPurge()}
			oncancel={() => trash.cancelPurge()}
			onclear={() => trash.select({ ids: [], anchor: null, cursor: null })}
		/>
	{:else}
		<ContextMenu items={menu} label={aimed.length ? "File actions" : "Folder actions"} onselect={act} class="files-area" oncontextmenucapture={aim} onkeydowncapture={aimKey}>
			{#if view.view === "recent" || view.view === "starred" || view.view === "tray"}
				<FilesCollection
					kind={view.view}
					rows={collection}
					loading={view.view === "starred" && !shell?.pins.loaded}
					selection={collectionPick}
					onselectionchange={(s) => (collectionPick = s)}
					onopen={(row) => void goto(row.href)}
					thumb={(row) => thumbs.of(projectId(), row.id)}
					onvisible={(row) => thumbs.want(projectId(), row.id, row.name)}
					onremove={view.view === "tray" ? (row) => tray.remove({ kind: "file", id: row.id }) : undefined}
				/>
			{:else if mode.mode === "columns"}
				<FilesColumns
					columns={columns.columns}
					name={folderName}
					{rows}
					selection={folder.selection}
					renaming={folder.renaming}
					busy={folder.busy}
					loading={folder.loading || waiting}
					preview={target && !target.dir ? columnPreview : undefined}
					onselectionchange={(s) => folder.select(s)}
					onopen={open}
					onup={() => folderPath && void goto(href(parentOf(folderPath)))}
					onrename={(path) => folder.startRename(path)}
					onrenamecommit={(typed) => void folder.commitRename(typed)}
					onrenamecancel={() => folder.cancelRename()}
					onmove={(paths, to) => void moveTo(paths, to)}
				/>
			{:else}
				<div class={["split", { phone: viewport.phone }]} data-files-view={mode.mode}>
					<div class="main" bind:this={area} onscrollcapture={onscroll}>
						<FilesToolbar
							filter={folder.filter}
							sort={folder.sort}
							showHidden={folder.showHidden}
							hidden={folder.hidden}
							{hiddenLabel}
							selected={folder.selected.length}
							total={rows.length}
							truncated={folder.listing?.truncated ?? false}
							renameHint={renamingHint}
							{sync}
							syncText={syncStatus(copies.copies)}
							here={!!here}
							onfilter={(value) => folder.setFilter(value)}
							onsort={(key) => folder.setSort(key)}
							ontogglehidden={() => folder.toggleHidden()}
						/>
						{#if mode.mode === "grid" && rows.length}
							<FilesGrid
								{rows}
								href={rowHref}
								selection={folder.selection}
								{sync}
								syncOf={spread ? syncOf : null}
								{thumb}
								renaming={folder.renaming}
								busy={folder.busy}
								onselectionchange={(s) => folder.select(s)}
								onopen={open}
								onvisible={visible}
								onrename={(path) => folder.startRename(path)}
								onrenamecommit={(typed) => void folder.commitRename(typed)}
								onrenamecancel={() => folder.cancelRename()}
								onmove={(paths, to) => void moveTo(paths, to)}
							/>
						{:else}
							<FilesTable
								phone={viewport.phone}
								rows={listRows}
								selection={folder.selection}
								sort={folder.sort}
								filter={folder.filter}
								loading={folder.loading || waiting}
								busy={folder.busy}
								error={folder.error}
								empty={folder.empty}
								empties={topEmpty}
								href={rowHref}
								expanded={peek.expanded}
								summary={(row) => insideSummary(row, folder.showHidden)}
								{sync}
								syncOf={spread ? syncOf : null}
								repoOf={(row) => (repoBySlug.has(row.path) ? { branch: repoBySlug.get(row.path) ?? null } : null)}
								renaming={folder.renaming}
								onselectionchange={(s) => folder.select(s)}
								onopen={open}
								onmove={(paths, to) => void moveTo(paths, to)}
								onsort={(key) => folder.setSort(key)}
								ontoggle={(path) => peek.toggle(path)}
								ontrash={() => void folder.trash()}
								onclear={() => folder.clearSelection()}
								onrenamecommit={(typed) => void folder.commitRename(typed)}
								onrenamecancel={() => folder.cancelRename()}
								bulkbar={nobar}
							/>
						{/if}
						{#if folder.selected.length > 1}<BulkBar {bulk} count={folder.selected.length} busy={folder.busy} onaction={onbulk} onclear={() => folder.clearSelection()} />{/if}
					</div>
					<!-- On, its column is always there: picking a row never moves the list. A phone's rises over it. -->
					{#if mode.inspector && openRepo && !folder.selected.length && !viewport.phone}
						<RepoInspector
							entry={openRepo}
							branches={branchesOf(repos.branches[openRepo.repo.id], openRepo.branch)}
							busy={repos.busy === openRepo.repo.id}
							canWrite={!!auth.user}
							onbranch={(name) => void repos.checkout(openRepo.repo.id, name).then((ok) => {
								if (!ok) return;
								find.stale();
								void folder.load();
							})}
							onfetch={() => void repos.fetch(openRepo.repo.id)}
							onreadonly={(on) => void repos.setReadOnly(openRepo.repo.id, on)}
							onfind={() => void showFind()}
							onsearch={() => findIn({ scope: "repo", repo: openRepo.repo.slug, name: openRepo.repo.slug })}
						/>
					{:else if mode.inspector && (folder.selected.length || !viewport.phone)}
						{@render insp(() => mode.setInspector(false))}
					{/if}
					<!-- Files dragged in from the desktop upload into this folder (A11). -->
					<div class="drop" class:on={drop.state !== "idle"} role="presentation" ondragenter={drop.area.dragenter} ondragover={drop.area.dragover} ondragleave={drop.area.dragleave} ondrop={drop.area.drop} data-files-drop={drop.state}>
						<DropTarget label={folderName} state={drop.state} hint={drop.state === "reject" ? "Uploads go into a folder" : `Upload into ${folderName}`} hintIcon="upload" hintAt="mid" class="target" />
					</div>
				</div>
			{/if}
		</ContextMenu>
	{/if}
</FilesPage>

{#snippet nobar()}{/snippet}

<!-- The item finder without the bar: Attach to item… from the menu and the inspector, files dropped on Items. -->
{#if !inFolder || folder.selected.length < 2 || mode.mode === "columns"}<BulkBar {bulk} count={0} bar={false} onaction={() => {}} onclear={() => {}} />{/if}

<Palette
	open={moving.open}
	query={moving.query}
	placeholder="Move {moving.paths.length === 1 ? (moving.paths[0] ?? '').split('/').pop() : plural(moving.paths.length, 'item')} to which folder?"
	label="Move to"
	items={moving.choices.map((path) => ({ id: path || "/", label: path || title, icon: "folder" as const, type: path ? undefined : "Top of the project" }))}
	loading={moving.loading}
	onQuery={(q) => (moving.query = q)}
	onSelect={(item) => {
		const paths = moving.paths;
		moving.close();
		void moveTo(paths, item.id === "/" ? "" : item.id);
	}}
	onClose={() => moving.close()}
>
	{#snippet empty()}<p class="p-c3 m-0 p-4">No folder by that name.</p>{/snippet}
</Palette>

<UploadProgress entries={uploads.entries} progress={uploads.progress} active={uploads.active} oncancel={(id) => uploads.cancel(id)} onretry={(id) => uploads.retry(id)} ondismiss={(id) => uploads.dismiss(id)} onclear={() => uploads.clear()} />
<FilePicker picker={fileComments.picker} />
<QuickOpen {find} onopen={(place, path) => openFound(place, path)} />
<SearchPanel {search} {places} onopen={(place, path, line) => openFound(place, path, line)} />

{#if allVersionsOf}
	<FileVersionsModal
		path={allVersionsOf}
		history={allVersions}
		runHref={(run) => `/${slug}/${scope}/runs/${run}`}
		onrestored={() => Promise.all([folder.load(), inspector.load()])}
		onclose={() => (allVersionsOf = null)}
	/>
{/if}

<style>
	.conflict-mode {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: auto;
		padding: 12px 16px;
	}
	.conflict-bar {
		display: flex;
		margin-bottom: 8px;
	}
	/* The menu belongs to a row, which is selected: no ring around the whole page. */
	:global(.files-area) {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	:global(.files-area.is-context) {
		box-shadow: none;
	}
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: minmax(0, 1fr);
		min-height: 0;
		flex: 1;
		position: relative;
	}
	.drop {
		position: absolute;
		inset: 8px;
		display: none;
		z-index: 5;
	}
	.drop.on {
		display: flex;
	}
	.drop > :global(.target) {
		flex: 1;
	}
	.split > :global(.p-inspector) {
		width: 320px;
		border-left: 1px solid var(--line);
	}
	/* A phone (A15): the list takes the width; the inspector rises from the foot over it, as a sheet. */
	.split.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.split.phone > :global(.p-inspector) {
		position: absolute;
		inset: auto 0 0 0;
		width: auto;
		max-height: 60%;
		overflow: auto;
		z-index: 4;
		border-left: 0;
		border-top: 1px solid var(--line);
		border-radius: var(--r-3) var(--r-3) 0 0;
		background: var(--raised);
		box-shadow: var(--shadow-2);
	}
	.main {
		position: relative;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
</style>
