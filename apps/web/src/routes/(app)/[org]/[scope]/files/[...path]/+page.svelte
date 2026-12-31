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
	import { Button, Icon, IconButton, Modal, Segmented, type Selection } from "@yard/shared/ui";
	import FilesToolbar from "#lib/files/FilesToolbar.svelte";
	import { inYard, metaFileOf, storageRows } from "#lib/files/meta-file.ts";
	import { folderCount, folderSummary, treeRows } from "#lib/files/peek.ts";
	import { FolderPeek } from "#lib/files/peek.svelte.ts";
	import { objectGroups, ProjectObjects } from "#lib/files/project-objects.svelte.ts";
	import { FileProvenance } from "#lib/files/provenance.svelte.ts";
	import { nameParts, renameHint } from "#lib/files/rename.ts";
	import { folderSync, syncMachines, syncStatus } from "#lib/files/sync.ts";
	import { ProjectCopies } from "#lib/files/sync.svelte.ts";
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
	import { DropTarget } from "@yard/shared/ui";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import BulkBar from "#lib/files/BulkBar.svelte";
	import FilePicker from "#lib/files/FilePicker.svelte";
	import QuickOpen from "#lib/files/QuickOpen.svelte";
	import SearchPanel from "#lib/files/SearchPanel.svelte";
	import UploadProgress from "#lib/files/UploadProgress.svelte";
	import { FilesBulk } from "#lib/files/bulk.svelte.ts";
	import { filesApi } from "#lib/files/client.ts";
	import { FileDrop } from "#lib/files/drop.svelte.ts";
	import { FileFind, FileSearch, type FindPlace } from "#lib/files/find.svelte.ts";
	import RepoInspector from "#lib/repos/RepoInspector.svelte";
	import { FilesRepos, branchesOf, repoFolder, repoOfFolder } from "#lib/repos/files-repos.svelte.ts";
	import { PanelComments } from "#lib/shell/panel/comments.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { UploadQueue } from "#lib/uploads-queue.svelte.ts";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import { untrack } from "svelte";
	import FilesEditor from "#lib/code/FilesEditor.svelte";
	import { editQuery } from "#lib/code/files-edit.ts";
	import { FilesEditState } from "#lib/code/files-edit.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import ConflictView from "#lib/conflicts/ConflictView.svelte";
	import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
	import { ConflictReview } from "#lib/conflicts/review.svelte.ts";
	import ConflictsView from "#lib/files/ConflictsView.svelte";
	import { conflictOf, conflictRows, filesAsk, withoutParams } from "#lib/files/landing.ts";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import { FILES_ASK_SOURCE, filesAskChips } from "#lib/files/ask-feed.ts";
	import { fileSlotContext } from "#lib/files/file-views.ts";
	import { syncFeedbackFileView } from "#lib/feedback/file-view.ts";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";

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

	// Folders looked into without opening them (A6): their few words, their counts, their entries expanded in place.
	const peek = new FolderPeek(projectId);
	const listRows = $derived(treeRows(folder.rows, peek.expanded, peek.children, folder.showHidden, folder.sort));
	$effect(() => {
		if (!project) return;
		const paths = [...folder.rows, ...root.all].filter((row) => row.dir && !row.bundle).map((row) => row.path);
		untrack(() => void peek.want(paths));
	});
	const summaryOf = (row: FolderRow) => (peek.children[row.path] ? folderSummary(peek.children[row.path]!, folder.showHidden) : null);
	// The project's machines (DM·sync): one read gives the Sync column, the toolbar's line and "Synced to".
	const copies = new ProjectCopies(projectId);
	$effect(() => {
		if (project) void copies.load(root.all[0]?.path ?? folder.all[0]?.path ?? null);
	});
	const sync = $derived(folderSync(copies.copies));
	// The column's "Yard objects" and its items to drop files on.
	const objects = new ProjectObjects(projectId);
	$effect(() => {
		if (project) void objects.load();
	});
	// The page's own: whether the inspector shows beside the list (the head's toggle).
	let inspectorOn = $state(true); // ui-state: the head's Inspector toggle

	/** The inspector's entry: the one selected (several selected show their count); one under an expanded folder too. */
	const target = $derived.by((): FolderRow | null => {
		const ids = folder.selection.ids;
		return ids.length === 1 ? (folder.all.find((row) => row.path === ids[0]) ?? peek.rowOf(ids[0]!)) : null;
	});
	const inspector = new FileInspectorState(projectId, () => target, { notify });
	// The mods' views for the entry (the `files.view` slot), under the inspector's comments; Feedback's own (core) while it is on.
	$effect(() => {
		const on = !shell?.frame.featuresOff.has("feedback");
		untrack(() => syncFeedbackFileView(on));
		return () => untrack(() => syncFeedbackFileView(false));
	});
	const slotContext = $derived(fileSlotContext(target, project?.id ?? null));
	// Recent, Starred and Tray select their tiles (A14); the selection is the page's, gone when the list changes.
	let collectionPick = $state<Selection>({ ids: [], anchor: null, cursor: null }); // ui-state: the tiles picked in a gathered list
	$effect(() => {
		void view.view;
		collectionPick = { ids: [], anchor: null, cursor: null };
	});
	// Ask looks at the selection, or the open folder (A15); in Recent, Starred and Tray at the tiles picked.
	$effect(() => {
		const inList = view.view === "recent" || view.view === "starred" || view.view === "tray";
		const picked = inList ? collectionPick.ids.map((path) => ({ path, dir: false })) : folder.selected.map((path) => ({ path, dir: (folder.all.find((row) => row.path === path) ?? peek.rowOf(path))?.dir ?? false }));
		const chips = view.view === "folder" ? filesAskChips(picked, folderPath || null) : inList ? filesAskChips(picked, null) : [];
		return untrack(() => askContext.set(FILES_ASK_SOURCE, chips));
	});
	// Where the selected file came from and where it went (A9): its object's makers and the items it is attached to.
	const provenance = new FileProvenance(() => slug || null, () => fileObject);
	$effect(() => {
		void fileObject;
		untrack(() => void provenance.load());
	});
	const metaFile = $derived(target && !target.dir ? metaFileOf(target.path) : null);
	// All versions (A34), over the inspector's last five: the path whose history is open.
	let allVersionsOf = $state<string | null>(null);
	const allVersions = new DocHistoryState(projectId, () => allVersionsOf, { notify });

	const href = (to: string) => filesHref(slug, scope, to);

	// The editor in Files (A24): `files/<file>?edit` (or `?ref=`) opens the file in the code editor instead of the folder.
	const editAsk = $derived(editQuery(page.url.searchParams, page.url.hash));
	const editing = $derived(view.view === "folder" && editAsk.edit && !!folderPath);
	const editor = new FilesEditState(() => ({ workspaceId: project?.id ?? null, path: folderPath, query: editAsk, phone: viewport.phone, canWrite: true }), { notify });
	$effect(() => {
		if (!project || !editing) return;
		void [project.id, folderPath, editAsk.ref, viewport.phone];
		untrack(() => void editor.load());
	});
	// The project's open conflicts, kept current from its channel: `~conflicts` lists them, the column counts them.
	const conflicts = $derived.by(() => {
		const ws = project?.id;
		return ws ? untrack(() => new ConflictsState(ws)) : null;
	});
	$effect(() => {
		const current = conflicts;
		if (!current) return;
		return untrack(() => current.start());
	});
	const conflictList = $derived(conflicts ? conflictRows(conflicts.list) : []);
	// Conflict mode (A23): `files/…?conflict=<id>` settles that conflict in the three-way view instead of the folder;
	// `~conflicts?id=<id>` (where the old `/conflicts?id=` lands) opens it from the list.
	const conflictId = $derived(conflictOf(page.url.searchParams, view.view === "conflicts"));
	const closeConflict = () => void goto(withoutParams(page.url, ["conflict", "id"]), { replace: true, reset: false });
	const conflict = $derived.by(() => {
		const id = conflictId;
		const ws = project?.id;
		if (!id || !ws) return null;
		return untrack(
			() =>
				new ConflictReview(ws, id, {
					onresolved: ({ keptAs }) => {
						conflicts?.settled(id);
						notify(keptAs ? `Kept both. The incoming version is ${keptAs}, saved to history.` : "Conflict resolved and saved to history");
						closeConflict();
						void folder.load();
					},
				}),
		);
	});
	$effect(() => {
		const current = conflict;
		if (!current) return;
		untrack(() => void current.load());
		return () => current.dispose();
	});
	const switchHref = $derived(`${href(folderPath)}?edit${editor.target.root.scope !== "repo" && editor.branch ? `&ref=${encodeURIComponent(editor.branch)}` : ""}`);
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
		if (view.view === "folder" && !editing) {
			void folderPath;
			void folder.load();
		} else if (view.view === "history") void history.load();
	});
	$effect(() => {
		if (!project || view.view !== "folder" || editing || mode.mode !== "columns") return;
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
	// The selected file's object (F50): what its comments hang on, made the first time it is asked for.
	let objectOf = $state<{ path: string; id: string } | null>(null);
	const fileComments = new PanelComments();
	$effect(() => {
		const id = project?.id;
		const path = target && !target.dir ? target.path : null;
		if (!id || !path) {
			objectOf = null;
			void fileComments.load(null);
			return;
		}
		if (objectOf?.path === path) return;
		untrack(() => {
			filesApi.object(id, path).then(
				(found) => {
					if (target?.path !== path) return;
					objectOf = { path, id: found.id };
					void fileComments.load(found.id);
				},
				() => (objectOf = null),
			);
		});
	});
	$effect(() => () => fileComments.system.dispose());
	const fileObject = $derived(objectOf && objectOf.path === target?.path ? objectOf.id : null);
	// The shell's right panel Inspector tab tells of the same entry (its props), while this page shows it; its Comments tab the file's threads.
	$effect(() => {
		if (!panel) return;
		const row = target;
		return panel.setObject(row ? { id: fileObject ?? row.path, kind: row.bundle ? row.kind.toLowerCase() : "file", title: row.name, href: rowHref(row) ?? undefined, props: inspector.props, comments: !!fileObject } : null);
	});

	// Uploads (A11): a queue with progress, Cancel and Retry; what arrives moves into the open folder.
	const uploads = new UploadQueue();
	const drop = new FileDrop(
		(files) => upload(files),
		() => !!project && view.view === "folder" && !editing,
	);
	const bulk = new FilesBulk(projectId, { notify, urlOf: (id, path) => rawFileUrl(id, { scope: "workspace" }, path) });

	// Repositories in Files (A13): each a folder `repos/<slug>`; the open one's inspector has its ref picker.
	const repos = new FilesRepos(projectId, { notify });
	$effect(() => {
		if (project) void repos.load();
	});
	const openRepo = $derived(view.view === "folder" ? repoOfFolder(repos.repos, folderPath) : null);
	$effect(() => {
		if (openRepo) void repos.loadBranches(openRepo.repo.id);
	});
	const sideRepos = $derived(repos.repos.map((r) => ({ name: r.repo.slug, href: href(repoFolder(r.repo.slug)), branch: r.branch, active: openRepo?.repo.id === r.repo.id })));
	const places = $derived<FindPlace[]>([{ scope: "workspace" }, ...repos.repos.filter((r) => r.status === "ready").map((r) => ({ scope: "repo" as const, repo: r.repo.slug, name: r.repo.slug }))]);

	// ⌘O finds a file by name, ⌘⇧F searches in them (A13).
	const find = new FileFind(projectId, () => places);
	const search = new FileSearch(projectId);
	const placePath = (place: FindPlace, path: string) => (place.scope === "repo" ? `${repoFolder(place.repo)}/${path}` : path);
	function openFound(place: FindPlace, path: string, line?: number) {
		find.close();
		search.close();
		const full = placePath(place, path);
		const ask = line ? `?edit#L${line}` : "";
		if (line) void goto(`${href(full)}${ask}`);
		else void goto(href(parentOf(full))).then(() => folder.select({ ids: [full], anchor: full, cursor: full }));
	}
	function findIn(place?: FindPlace) {
		if (place) search.setPlace(place);
		search.show();
	}
	// An address's ask (A77, `#lib/files/landing.ts`): `?kind=&q=` fill the filter bar, `?q=` on the top searches the
	// contents. Applied once, then taken out of the address.
	$effect(() => {
		if (!project || view.view !== "folder" || editing) return;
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
			const off = [
				commands.provide("palette.files", () => void find.show()),
				commands.provide("files.search", () => findIn()),
			];
			return () => off.forEach((f) => f());
		});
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
			notify(paths.length === 1 ? "Uploaded 1 file" : `Uploaded ${paths.length} files`);
		});
	}

	/** The bar over two or more selected (A11). */
	function onbulk(action: string) {
		const paths = folder.selected;
		const rows = folder.all.filter((row) => paths.includes(row.path));
		if (action === "ask") panel?.ask();
		else if (action === "download") void bulk.download(rows, folderPath, folderName);
		else if (action === "copy") void bulk.copyPaths(paths);
		else if (action === "attach") bulk.chooseItem(paths);
		else if (action === "trash") void folder.trash(paths).then(() => trash.load());
	}

	async function copyPath(path: string) {
		try {
			await navigator.clipboard.writeText(path);
			notify("Copied the path");
		} catch {
			notify("The path could not be copied", "error");
		}
	}

	const SIDE_TITLES = { history: "History", trash: "Trash", conflicts: "Conflicts", recent: "Recent", starred: "Starred", tray: "Tray" } as const;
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
	// The column's head, objects, machines and org (A6).
	const repoBySlug = $derived(new Map(repos.repos.map((r) => [repoFolder(r.repo.slug), r.branch])));
	const sideMore = $derived({
		onsearch: project ? () => void find.show() : undefined,
		onnewfolder: project && view.view === "folder" ? () => void folder.newFolder() : undefined,
		starredCount: starredPaths.size,
		folderCounts: Object.fromEntries(root.all.filter((row) => row.dir && peek.children[row.path]).map((row) => [href(row.path), folderCount(peek.children[row.path]!, folder.showHidden)])),
		objects: project && objects.loaded ? objectGroups(objects.objects, repos.repos.length, (app) => `/${slug}/${scope}/${app}`, `/${slug}/${scope}/settings/repos`) : [],
		yardPath: project ? `${project.key ?? project.name}/.yard` : undefined,
		items: objects.items.map((item) => ({ ...item, href: `/${slug}/${scope}/items/${encodeURIComponent(item.key)}` })),
		ondropitem: (item: { id: string; key: string; title: string }, paths: string[]) => void bulk.attachPaths(item, paths),
		machines: syncMachines(copies.copies),
		manageHref: `/${slug}/settings/machines`,
		orgName: project ? (org.org?.name ?? null) : null,
		orgHref: project ? filesHref(slug, "all", "") : null,
		orgProjects: scopes.loaded ? Math.max(0, scopes.projects.length - 1) : null,
	});
	const hint = $derived({
		links: [
			{ label: "Docs", href: `/${slug}/${scope}/docs` },
			{ label: "Prototypes", href: `/${slug}/${scope}/prototypes` },
			{ label: "Items", href: `/${slug}/${scope}/items` },
			{ label: "Automations", href: `/${slug}/${scope}/automations` },
			{ label: "Repos", href: `/${slug}/${scope}/settings/repos` },
		],
	});
	const renamingHint = $derived.by(() => {
		const at = folder.renaming?.path;
		const row = at ? folder.all.find((r) => r.path === at) : null;
		return row ? renameHint(nameParts(row.name, row.dir)) : null;
	});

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

<svelte:window {onkeydown} ondragenter={drop.window.dragenter} ondragleave={drop.window.dragleave} ondrop={drop.window.drop} ondragend={drop.window.dragend} />
<svelte:head><title>{view.view === "folder" ? "Files" : SIDE_TITLES[view.view]} · {title}</title></svelte:head>

{#snippet actions()}
	{#if project && view.view === "folder"}
		<Segmented items={FILES_VIEW_ITEMS} value={mode.mode} onchange={(value) => mode.set(value)} size="sm" role="radio" compact label="View" />
		<NewMenu folder={folderName} disabled={folder.busy} {onnew} />
		{#if !viewport.phone && mode.mode !== "columns"}
			<IconButton label="Inspector" toggle active={inspectorOn} onclick={() => (inspectorOn = !inspectorOn)} data-files-inspector-toggle><Icon name="panel-right" size="sm" /></IconButton>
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
		ontrash={() => inspector.row && void folder.trash([inspector.row.path]).then(() => trash.load())}
		oncopypath={() => inspector.row && void copyPath(inspector.row.path)}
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
		comments={fileObject ? fileThreads : undefined}
		views={slotContext && viewRegistry.forSlot("files.view").length ? fileViews : undefined}
	/>
{/snippet}

{#snippet fileViews()}
	{#if slotContext}
		<SlotHost registry={viewRegistry} slot="files.view" workspaceId={project?.id ?? null} context={slotContext} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
	{/if}
{/snippet}

{#snippet fileThreads()}
	<ObjectCommentsView comments={fileComments.system} title={inspector.row?.name ?? ""} members={fileComments.members} me={auth.user?.id} canWrite={!!auth.user} onfromfiles={(key) => fileComments.fromFiles(key)} />
{/snippet}

<FilesPage
	{title}
	{crumbs}
	at={view.view}
	rootHref={project ? href("") : null}
	folders={topFolders}
	{projects}
	repos={sideRepos}
	historyHref={project ? href("~history") : null}
	trashHref={project ? href("~trash") : null}
	trashCount={project && trash.loaded ? trash.entries.length : null}
	conflictsHref={project ? href("~conflicts") : null}
	conflictsCount={conflicts?.loaded ? conflictList.length : null}
	recentHref={project ? href("~recent") : null}
	starredHref={project ? href("~starred") : null}
	trayHref={project ? href("~tray") : null}
	{trayCount}
	phone={viewport.phone}
	more={sideMore}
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
	{:else if conflict}
		<section class="conflict-mode" data-files-conflict={conflict.id}>
			<div class="conflict-bar">
				<Button size="sm" variant="ghost" icon="arrow-left" onclick={closeConflict}>{view.view === "conflicts" ? "Back to conflicts" : "Back to files"}</Button>
			</div>
			{#key conflict}
				<ConflictView review={conflict} canEdit phone={viewport.phone} onasked={() => panel?.ask()} />
			{/key}
		</section>
	{:else if editing}
		<FilesEditor
			name={editor.name}
			path={folderPath}
			status={editor.status}
			error={editor.error}
			text={editor.draft}
			readOnly={editor.readOnly}
			ref={editor.ref}
			sha={editor.sha}
			{switchHref}
			folderHref={href(parentOf(folderPath))}
			line={editor.line}
			phone={viewport.phone}
			lines={editor.lines}
			dirty={editor.dirty}
			saving={editor.saving}
			onchange={(text) => editor.edit(text)}
			onsave={() => void editor.save()}
			onretry={() => void editor.load()}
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
			onrevert={(sha, mode) => history.askRevert(sha, mode)}
			onconfirm={() => void history.confirmRevert()}
			oncancel={() => history.cancelRevert()}
		/>
	{:else if view.view === "conflicts"}
		<ConflictsView rows={conflictList} href={(id) => `${href("~conflicts")}?id=${encodeURIComponent(id)}`} loading={!conflicts?.loaded} error={conflicts?.error ?? null} />
	{:else if view.view === "recent" || view.view === "starred" || view.view === "tray"}
		<FilesCollection
			kind={view.view}
			rows={collection}
			loading={view.view === "starred" && !shell?.pins.loaded}
			selection={collectionPick}
			onselectionchange={(s) => (collectionPick = s)}
			thumb={(row) => thumbs.of(projectId(), row.id)}
			onvisible={(row) => thumbs.want(projectId(), row.id, row.name)}
			onremove={view.view === "tray" ? (row) => tray.remove({ kind: "file", id: row.id }) : undefined}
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
		<div class={["split", { phone: viewport.phone }]} data-files-view={mode.mode}>
			<div class="main">
				{#if mode.mode !== "canvas"}
					<FilesToolbar
						filter={folder.filter}
						sort={folder.sort}
						showHidden={folder.showHidden}
						hidden={folder.hidden}
						selected={folder.selected.length}
						total={folder.rows.length}
						truncated={folder.listing?.truncated ?? false}
						renameHint={renamingHint}
						{sync}
						syncText={syncStatus(copies.copies)}
						onfilter={(value) => folder.setFilter(value)}
						onsort={(key) => folder.setSort(key)}
						ontogglehidden={() => folder.toggleHidden()}
					/>
				{/if}
				{#if mode.mode === "grid"}
					<FilesGrid
						rows={folder.rows}
						selection={folder.selection}
						{sync}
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
						rows={listRows}
						selection={folder.selection}
						sort={folder.sort}
						filter={folder.filter}
						showHidden={folder.showHidden}
						loading={folder.loading}
						busy={folder.busy}
						error={folder.error}
						empty={folder.empty}
						href={rowHref}
						expanded={peek.expanded}
						summary={summaryOf}
						{sync}
						repoOf={(row) => (repoBySlug.has(row.path) ? { branch: repoBySlug.get(row.path) ?? null } : null)}
						hint={folderPath === "" && folder.hidden > 0 ? hint : null}
						renaming={folder.renaming}
						onselectionchange={(s) => folder.select(s)}
						onsort={(key) => folder.setSort(key)}
						ontoggle={(path) => void peek.toggle(path)}
						ontogglehidden={() => folder.toggleHidden()}
						ontrash={() => void folder.trash().then(() => trash.load())}
						onclear={() => folder.clearSelection()}
						onrenamecommit={(typed) => void folder.commitRename(typed)}
						onrenamecancel={() => folder.cancelRename()}
						bulkbar={folder.selected.length > 1 ? bulkbar : undefined}
					/>
				{/if}
				{#if mode.mode !== "list" && folder.selected.length > 1}{@render bulkbar()}{/if}
			</div>
			{#if !inspectorOn && !viewport.phone}
				<!-- The head's Inspector toggle is off: the list takes the width. -->
			{:else if folder.selected.length}
				{@render insp(() => folder.clearSelection())}
			{:else if openRepo}
				<RepoInspector
					entry={openRepo}
					branches={branchesOf(repos.branches[openRepo.repo.id], openRepo.branch)}
					busy={repos.busy === openRepo.repo.id}
					canWrite={!!auth.user}
					onbranch={(name) => void repos.checkout(openRepo.repo.id, name).then((ok) => {
						if (ok) find.stale();
						if (ok) void folder.load();
					})}
					onfetch={() => void repos.fetch(openRepo.repo.id)}
					onreadonly={(on) => void repos.setReadOnly(openRepo.repo.id, on)}
					onfind={() => void find.show()}
					onsearch={() => findIn({ scope: "repo", repo: openRepo.repo.slug, name: openRepo.repo.slug })}
				/>
			{/if}
			<!-- Files dragged in from the desktop upload into this folder (A11). -->
			<div class="drop" class:on={drop.state !== "idle"} role="presentation" ondragenter={drop.area.dragenter} ondragover={drop.area.dragover} ondragleave={drop.area.dragleave} ondrop={drop.area.drop} data-files-drop={drop.state}>
				<DropTarget label={folderName} state={drop.state} hint={drop.state === "reject" ? "Uploads go into a folder" : `Upload into ${folderName}`} hintIcon="upload" hintAt="mid" class="target" />
			</div>
		</div>
	{/if}
</FilesPage>

{#snippet bulkbar()}
	<BulkBar {bulk} count={folder.selected.length} busy={folder.busy} onaction={onbulk} onclear={() => folder.clearSelection()} />
{/snippet}

{#if folder.selected.length < 2 || view.view !== "folder"}
	<!-- The item finder without the bar: Attach to an item… from the inspector, files dropped on nothing. -->
	<BulkBar {bulk} count={0} bar={false} onaction={() => {}} onclear={() => {}} />
{/if}

<UploadProgress entries={uploads.entries} progress={uploads.progress} active={uploads.active} oncancel={(id) => uploads.cancel(id)} onretry={(id) => uploads.retry(id)} ondismiss={(id) => uploads.dismiss(id)} onclear={() => uploads.clear()} />
<FilePicker picker={fileComments.picker} />
<QuickOpen {find} onopen={(place, path) => openFound(place, path)} />
<SearchPanel {search} {places} onopen={(place, path, line) => openFound(place, path, line)} />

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
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		min-height: 0;
		height: 100%;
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
		min-width: 0;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
	}
</style>
