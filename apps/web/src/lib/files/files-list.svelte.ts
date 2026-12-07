/**
 * The Files page's list: every resource of the workspace in one table (docs, prototypes, sheets, repositories,
 * research, and what was uploaded to `uploads/`), filtered by kind and by name, sorted by when it was edited, and
 * selected several at once. What the selection bar does (add to a chat or a project, pin, move, delete, archive …)
 * goes through what the sidebar already does to its rows (`NavItemActions`, `NavBulk`) and through the workspace's
 * files (`WorkspaceFiles`) for uploads. Delete asks nothing: one toast offers Undo for every kind deleted together
 * (`undo-delete.svelte.ts`); uploads are only left out of the list until it ends. One per page.
 */
import { dragKinds, itemOfWorkRef, refsOfDrop, setItemDrag, type IconName, type NavDoc, type SelectionAction, type WorkRef } from "@yard/shared/ui";
import type { CodeRoot } from "#lib/code/roots.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { BulkSection } from "#lib/workspace/nav-bulk.svelte.ts";
import { Selection } from "#lib/workspace/selection.svelte.ts";
import type { SidebarState } from "#lib/workspace/sidebar.svelte.ts";
import { shortWhen } from "#lib/workspace/projects-page.svelte.ts";
import { bulkSummary, countedLabel, type BulkFailure } from "#lib/workspace/bulk-run.ts";
import { undoDeletes, type DeletePart } from "#lib/state/undo-delete.svelte.ts";
import type { WorkspaceFiles } from "./files.svelte.ts";
import { rowOfEntity, rowOfProject, modKindLabel, type EverythingEntities, type ExtraRow } from "#lib/everything/everything-rows.svelte.ts";
import { modActionLabel, runModAction } from "#lib/everything/selection.ts";
import { FILE_KINDS, datePasses, kindPasses, sharedOf, type DateFilter, type KindFilter, type RowKind } from "#lib/everything/filters.ts";
import { tray } from "#lib/everything/tray.svelte.ts";
import { EverythingTags, markedBy } from "#lib/everything/tags.svelte.ts";

export type FileKind = RowKind;
export type FileFilter = KindFilter;
export type EverythingSort = "recent" | "name" | "status";
export { FILE_KINDS, kindPasses, datePasses, type DateFilter };

/** One row of the list. */
export interface FileRow {
	/** `<kind>:<id>`, unique in the list. */
	key: string;
	kind: FileKind;
	title: string;
	href: string;
	icon: IconName;
	mono?: boolean;
	/** Who made or last edited it, when known. */
	by?: string;
	/** When it was made or last edited, as ISO, when known. */
	at?: string;
	/** The sidebar's row: its menu, its drag, its bulk actions. Uploads have none. */
	nav?: NavDoc;
	/** The sidebar section the row's bulk actions run in. */
	section?: BulkSection;
	/** An upload: its path under the workspace's home. */
	path?: string;
	/** Where it stands (a project's status, a task's state): the Status filter and sort. */
	status?: string;
	/** The project it belongs to, by id: the Project filter. */
	project?: string;
	/** A mod's kind (`jira.issue`). */
	entityKind?: string;
	/** Everything's own rows: what a chat takes, and how a folder or the tray links it. */
	extra?: Pick<ExtraRow, "ref" | "link">;
	/** The mod actions it offers (its `Actions` component). */
	modActions?: string[];
}

export const KIND_WORD: Record<FileKind, string> = { doc: "Doc", prototype: "Prototype", sheet: "Sheet", repo: "Repository", research: "Research", upload: "Upload", project: "Project", chat: "Chat", monitor: "Monitor", task: "Task", folder: "Folder", chart: "Chart", entity: "Item" };
export const FILTERS: { id: FileFilter; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "project", label: "Projects" },
	{ id: "doc", label: "Docs" },
	{ id: "files", label: "Files" },
	{ id: "chat", label: "Chats" },
	{ id: "monitor", label: "Monitors" },
	{ id: "chart", label: "Charts" },
	{ id: "task", label: "Tasks" },
	{ id: "folder", label: "Folders" },
	{ id: "message", label: "Sent files" },
];
/** The list shows this many rows before "Show all". */
export const FIRST_ROWS = 25;
const UPLOADS = "uploads/";
const WORKSPACE: CodeRoot = { scope: "workspace" };
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

export type FilesBulkId = "open" | "chat" | "project" | "folder" | "newfolder" | "tag" | "tray" | "pin" | "unpin" | "move" | "delete" | "work" | "archive" | "restore" | `mod:${string}`;
/** Open takes this many at once; more would be a wall of tabs. */
const OPEN_AT_ONCE = 8;

const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** The Files list on screen, while it is: the palette offers what its selection bar does with the rows selected. */
export const filesOnScreen = $state<{ list: FilesList | null }>({ list: null });

export class FilesList {
	query = $state("");
	filter = $state<FileFilter>("all");
	/** Newest first (the default), or oldest first. */
	sort = $state<"desc" | "asc">("desc");
	/** What the rows are ordered by: when they changed (the default), their name, or their status. */
	order = $state<EverythingSort>("recent");
	status = $state<string>("any");
	person = $state<string>("any");
	date = $state<DateFilter>("any");
	project = $state<string>("any");
	/** A folder of Everything: only what it links. */
	folder = $state<string | null>(null);
	showAll = $state(false);
	readonly selection = new Selection();
	/** The row whose ⋯ menu is open, and where. */
	menu = $state.raw<{ key: string; anchor: HTMLElement; point?: { x: number; y: number } } | null>(null);
	/** A bar button that opens a list of projects (Add to a project…, Move), while it is open. */
	picking = $state.raw<{ id: "project" | "move" | "folder"; anchor: HTMLElement } | null>(null);
	/** "Tag": the bar's list of tags, while it is open (its own field: the project menu takes any other `picking`). */
	tagging = $state.raw<{ anchor: HTMLElement } | null>(null);
	/** A mod's action over the selection, shown before it runs: one `mod.run` for every row. */
	preview = $state.raw<{ action: string; rows: FileRow[] } | null>(null);
	running = $state<FilesBulkId | null>(null);
	/** The row whose name is being typed anew. */
	renaming = $state<string | null>(null);

	#session: WorkspaceSession;
	#sidebar: () => SidebarState | null;
	#files: WorkspaceFiles | null;
	/** Everything's projects, chats and the store's things; without it the list is files only. */
	readonly entities: EverythingEntities | null;
	/** Everything's tags: a chip each, and the bar's Tag. */
	readonly tags: EverythingTags | null;

	constructor(session: WorkspaceSession, sidebar: () => SidebarState | null, files: WorkspaceFiles | null, entities: EverythingEntities | null = null) {
		this.#session = session;
		this.#sidebar = sidebar;
		this.#files = files;
		this.entities = entities;
		this.tags = entities ? new EverythingTags(entities) : null;
		// The tree is made here, not first inside `rows`: state a derived creates is not one of its dependencies, so the
		// uploads would never show once listed.
		files?.tree(WORKSPACE);
	}

	/** Keeps the uploads listed while the page is on screen, and lends its selection to the palette. Called from a component's effect. */
	use(): () => void {
		filesOnScreen.list = this;
		const stop = this.#files?.tree(WORKSPACE).use();
		return () => {
			if (filesOnScreen.list === this) filesOnScreen.list = null;
			stop?.();
		};
	}

	/** How many selected rows the bar's "Add to a chat…" or "Add to a project…" takes: the palette's selection rows. */
	offers(id: "chat" | "project"): number {
		return this.#targets(id, this.picked).length;
	}

	/** The palette's selection row: the bar's action, its project list hung from the bar's own button. */
	askFromPalette(id: "chat" | "project"): void {
		const bar = document.querySelector<HTMLElement>("[data-files-selection]");
		const anchor = bar?.querySelector<HTMLElement>(`[data-bulk-action='${id}']`) ?? bar;
		if (anchor) this.ask(id, anchor);
	}

	get canEdit(): boolean {
		return this.#session.canEdit;
	}

	get workspaceId(): string | undefined {
		return this.#session.workspace?.id;
	}

	/** The reader, who may delete their own comments. */
	get me(): string {
		return this.#session.user.id;
	}

	/** Says what went wrong, as the rest of the page does. */
	readonly toast = (text: string): void => this.#session.toast(text, "error");
	/** A note that something worked ("Link copied"). */
	readonly notify = (text: string): void => this.#session.toast(text);

	get base(): string {
		return `/${this.#session.orgSlug}/w/${this.#session.workspace?.slug ?? this.#session.slug}`;
	}

	/** Every resource, before the filter. */
	readonly rows = $derived.by<FileRow[]>(() => {
		const session = this.#session;
		const kinds = this.#sidebar()?.kinds;
		const library = session.sheets?.library.docs ?? [];
		const rows: FileRow[] = [];
		const add = (kind: FileKind, section: BulkSection, list: NavDoc[] | undefined, extra: (row: NavDoc) => Partial<FileRow> = () => ({})) => {
			for (const nav of list ?? []) {
				if (nav.archived && kind !== "doc") continue;
				rows.push({ key: `${kind}:${nav.id}`, kind, title: nav.title || "Untitled", href: nav.href, icon: ICON[kind], mono: nav.mono, nav, section, ...extra(nav) });
			}
		};
		add("doc", "docs", kinds?.docs, (nav) => ({ at: library.find((doc) => doc.id === nav.id)?.createdAt ?? undefined }));
		add("prototype", "prototypes", kinds?.prototypes);
		add("sheet", "canvases", kinds?.canvases, (nav) => ({ by: session.sheets?.byId(nav.id)?.createdBy?.name.split(" ")[0] }));
		add("repo", "repos", kinds?.repos);
		add("research", "research", kinds?.research, (nav) => ({ by: session.sheets?.byId(nav.id)?.createdBy?.name.split(" ")[0] }));
		const tree = this.#files?.tree(WORKSPACE);
		for (const path of tree?.files ?? []) {
			if (!path.startsWith(UPLOADS) || path.endsWith("/") || path.slice(UPLOADS.length).includes("/")) continue;
			const name = path.slice(UPLOADS.length);
			if (name.startsWith(".") || undoDeletes.isHidden(`upload:${path}`)) continue;
			rows.push({ key: `upload:${path}`, kind: "upload", title: name, href: `${this.base}/everything?path=${encodeURIComponent(path)}`, icon: IMAGE.test(name) ? "image" : "file", path });
		}
		const entities = this.entities;
		if (entities) {
			const extra = (row: ExtraRow, modActions?: string[]): FileRow => ({ key: row.key, kind: row.kind, title: row.title, href: row.href, icon: row.icon, by: row.by, at: row.at, status: row.status, project: row.project, entityKind: row.entityKind, extra: { ref: row.ref, link: row.link }, modActions });
			for (const container of session.containers) rows.push(extra(rowOfProject(container, this.base)));
			// Chats and monitors come as entities too (their adapters): one list, one row builder.
			for (const entity of entities.entities) {
				const row = rowOfEntity(entity, this.base);
				if (row) rows.push(extra(row, (entity.components.Actions?.data as { ids?: string[] } | undefined)?.ids));
			}
		}
		return rows;
	});

	/** How many of each kind: the filter chips say it. */
	readonly counts = $derived.by(() => {
		const counts: Record<string, number> = {};
		const bump = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
		for (const row of this.rows) {
			if (row.nav?.archived) continue;
			bump("all");
			bump(row.kind);
			if (FILE_KINDS.includes(row.kind)) bump("files");
			if (row.entityKind) bump(`mod:${row.entityKind}`);
			for (const tag of this.#marked) if (this.#isIn(row, tag.marks)) bump(`tag:${tag.id}`);
		}
		return counts;
	});

	/** The chips: Everything's kinds when it lists more than files (with each mod's kind), else the file kinds. */
	readonly filters = $derived.by<{ id: FileFilter; label: string }[]>(() => {
		if (!this.entities) return [{ id: "all", label: "All" }, { id: "doc", label: "Docs" }, { id: "prototype", label: "Prototypes" }, { id: "sheet", label: "Sheets" }, { id: "repo", label: "Repositories" }, { id: "upload", label: "Uploads" }, { id: "message", label: "Messages" }];
		const mods = [...new Set(this.rows.map((row) => row.entityKind).filter((kind): kind is string => !!kind))].sort();
		const tags = (this.tags?.list ?? []).map((tag) => ({ id: `tag:${tag.id}` as FileFilter, label: `# ${tag.title}` }));
		return [...FILTERS.slice(0, -1), ...mods.map((kind) => ({ id: `mod:${kind}` as FileFilter, label: modKindLabel(kind) })), FILTERS[FILTERS.length - 1]!, ...tags];
	});

	/** Each tag, with what it marks. */
	readonly #marked = $derived.by(() => (this.tags?.list ?? []).map((tag) => ({ id: tag.id, marks: markedBy(tag) })));

	/** Whether a set of refs (a folder's, a tag's) holds a row, by its key or by its link. */
	#isIn(row: FileRow, refs: Set<string>): boolean {
		const link = this.linkOf(row);
		return refs.has(row.key) || (!!link && refs.has(`${link.kind}:${link.id}`));
	}

	/** The statuses, people and projects the rows have: the filter menus offer them. */
	readonly facets = $derived.by(() => {
		const statuses = new Set<string>();
		const people = new Set<string>();
		const projects = new Set<string>();
		for (const row of this.rows) {
			if (row.status) statuses.add(row.status);
			if (row.by) people.add(row.by);
			if (row.project) projects.add(row.project);
		}
		const titleOf = (id: string) => this.#session.containers.find((c) => c.id === id)?.title || id;
		return { statuses: [...statuses].sort(), people: [...people].sort(), projects: [...projects].map((id) => ({ id, title: titleOf(id) })).sort((a, b) => a.title.localeCompare(b.title)) };
	});

	/** The refs the open folder links, by `<kind>:<id>` and by id. */
	readonly #inFolder = $derived.by<Set<string> | null>(() => {
		if (!this.folder || !this.entities) return null;
		const folder = this.entities.folders.find((f) => f.id === this.folder);
		return new Set((folder?.refs ?? []).flatMap((ref) => [`${ref.kind}:${ref.id}`, ref.id]));
	});

	/** The rows the filters and the search leave, in the sort's order; archived docs only when searched for. */
	readonly found = $derived.by<FileRow[]>(() => {
		const needle = this.query.trim().toLowerCase();
		const inFolder = this.#inFolder;
		const tagged = this.filter.startsWith("tag:") ? (this.#marked.find((tag) => `tag:${tag.id}` === this.filter)?.marks ?? new Set<string>()) : null;
		const list = this.rows.filter(
			(row) =>
				kindPasses(row, this.filter) &&
				(needle ? row.title.toLowerCase().includes(needle) : !row.nav?.archived) &&
				(this.status === "any" || row.status === this.status) &&
				(this.person === "any" || row.by === this.person) &&
				(this.project === "any" || row.project === this.project) &&
				datePasses(row.at, this.date) &&
				(!inFolder || this.#isIn(row, inFolder)) &&
				(!tagged || this.#isIn(row, tagged)),
		);
		const dir = this.sort === "desc" ? -1 : 1;
		const byName = (a: FileRow, b: FileRow) => a.title.localeCompare(b.title);
		const byTime = (a: FileRow, b: FileRow) => (a.at && b.at ? dir * a.at.localeCompare(b.at) : a.at ? -1 : b.at ? 1 : 0);
		if (this.order === "name") return list.sort((a, b) => byName(a, b));
		if (this.order === "status") return list.sort((a, b) => (a.status ?? "~").localeCompare(b.status ?? "~") || byTime(a, b) || byName(a, b));
		return list.sort((a, b) => byTime(a, b) || byName(a, b));
	});

	/** How a folder or the tray links a row: any kind, unlike `ref`. */
	linkOf(row: FileRow): { kind: string; id: string; label: string } | null {
		if (row.extra) return row.extra.link;
		const ref = this.ref(row);
		return ref ? { kind: ref.kind, id: ref.kind === "file" && ref.path ? ref.path : ref.id, label: ref.label } : null;
	}

	/** The rows on screen: the first ones until "Show all". */
	readonly shown = $derived(this.showAll ? this.found : this.found.slice(0, FIRST_ROWS));
	readonly picked = $derived(this.selection.ordered(this.found.map((row) => row.key)).map((key) => this.found.find((row) => row.key === key)!));
	/** The head's box: every shown row selected, some, or none. */
	readonly allState = $derived<boolean | "mixed">(this.picked.length === 0 ? false : this.shown.every((row) => this.selection.has(row.key)) ? true : "mixed");

	/** When it was edited; nothing when that is not known (an upload, a repository). */
	edited(row: FileRow): string {
		return shortWhen(row.at);
	}

	/** Keeps the selection to what is listed. Called from a component's effect. */
	sync(): void {
		this.selection.prune(this.found.map((row) => row.key));
	}

	selectAll(): void {
		this.selection.replace(this.allState === true ? [] : this.shown.map((row) => row.key));
	}

	/** The box of a row, or ⌘/Ctrl- and Shift-click on it. */
	pick(row: FileRow, range: boolean): void {
		if (range) this.selection.range(this.shown.map((r) => r.key), row.key);
		else this.selection.toggle(row.key);
	}

	/** What a row stands for, as a chip of the composer, a pin and a drag. */
	ref(row: FileRow): WorkRef | null {
		if (row.extra) return row.extra.ref;
		if (row.path) return { kind: "file", id: row.path, label: row.title, path: row.path };
		return row.nav ? (this.#sidebar()?.items.ref(row.nav) ?? null) : null;
	}

	/** A drag of a row: the row alone, or, when it is one of two or more selected, every selected row of its kind, it first. */
	drag(row: FileRow, event: DragEvent): void {
		const ref = this.ref(row);
		if (!ref) return;
		const rest = this.selection.has(row.key) && this.picked.length > 1 ? this.picked.filter((other) => other.key !== row.key) : [];
		const refs = [{ row, ref }, ...rest.map((other) => ({ row: other, ref: this.ref(other) }))].filter((entry): entry is { row: FileRow; ref: WorkRef } => entry.ref?.kind === ref.kind);
		setItemDrag(
			event.dataTransfer,
			refs.map((entry) => {
				const dragged = itemOfWorkRef(entry.ref);
				return { ...dragged, data: { ...dragged.data, href: new URL(entry.row.href, window.location.origin).href } };
			}),
		);
	}

	// ── Dropped on a row ────────────────────────────────────────────────
	/** The row something is dragged over that takes it (a doc, a sheet, a prototype, research), as the sidebar's rows once did. */
	dropping = $state<string | null>(null);

	/** Something dragged over a row: it takes items when the sidebar's drop target for its kind does. */
	dropOver(row: FileRow, event: DragEvent): void {
		const sidebar = this.#sidebar();
		if (!row.nav || !sidebar || !this.#session.canEdit || !dragKinds(event.dataTransfer?.types).items || !sidebar.attachable(row.nav)) return;
		event.preventDefault();
		this.dropping = row.key;
	}

	/** Dropped on a row: each item goes to the row's natural place, through the sidebar's drop (refusals say why). */
	dropOn(row: FileRow, event: DragEvent): void {
		this.dropping = null;
		const sidebar = this.#sidebar();
		const refs = refsOfDrop(event.dataTransfer);
		if (!row.nav || !sidebar || !refs.length || !sidebar.attachable(row.nav)) return;
		event.preventDefault();
		for (const ref of refs) void sidebar.drop(row.nav, ref);
	}

	/** A row that can go to a chat as context (its menu's "Add as context"): anything with a ref, where work can start. */
	canAddAsContext(row: FileRow): boolean {
		return this.#targets("chat", [row]).length > 0;
	}

	/** "Add as context": the row into the work composer's context, as dragging it there would. */
	addAsContext(row: FileRow): void {
		const ref = this.ref(row);
		if (ref) this.#session.work?.open([ref]);
	}

	// ── Several at once ─────────────────────────────────────────────────
	#targets(id: FilesBulkId, rows: FileRow[]): FileRow[] {
		const session = this.#session;
		const pins = session.pins;
		const navRun = (action: "pin" | "unpin" | "work" | "archive" | "restore" | "delete") => {
			const sidebar = this.#sidebar();
			if (!sidebar) return [];
			return rows.filter((row) => row.nav && row.section && sidebar.rowsBulk.actions(row.section, [row.nav]).some((a) => a.id === action));
		};
		switch (id) {
			case "chat":
				return session.canEdit && session.work ? rows.filter((row) => !!this.ref(row)) : [];
			case "project":
				return session.canEdit && session.containers.length ? rows.filter((row) => !!this.ref(row)) : [];
			case "pin":
				return rows.filter((row) => {
					const ref = this.ref(row);
					return !!ref && pins.canPin(ref) && !pins.isPinned(ref);
				});
			case "unpin":
				return rows.filter((row) => {
					const ref = this.ref(row);
					return !!ref && pins.isPinned(ref);
				});
			case "move":
				return session.canEdit && session.containers.length ? rows.filter((row) => !!row.path) : [];
			case "delete":
				return [...navRun("delete"), ...(session.canEdit ? rows.filter((row) => !!row.path) : [])];
			case "work":
			case "archive":
			case "restore":
				return navRun(id);
			case "open":
				return rows.length <= OPEN_AT_ONCE ? rows : [];
			case "folder":
			case "newfolder":
				return this.entities && session.canEdit ? rows.filter((row) => !!this.linkOf(row) && row.kind !== "folder") : [];
			case "tag":
				return this.tags && session.canEdit ? rows.filter((row) => !!this.linkOf(row)) : [];
			case "tray":
				return rows.filter((row) => !!this.linkOf(row));
			default:
				return id.startsWith("mod:") ? rows.filter((row) => row.modActions?.includes(id.slice(4))) : [];
		}
	}

	/** The mod actions every selected row offers, by name. */
	readonly #sharedModActions = $derived.by<string[]>(() => {
		const rows = this.picked;
		if (!rows.length) return [];
		return sharedOf(rows.map((row) => row.modActions ?? []));
	});

	/** The bar's buttons for this selection: only those every selected row supports, so a mixed selection shows what they share. */
	readonly actions = $derived.by<SelectionAction[]>(() => {
		const rows = this.picked;
		const n = (id: FilesBulkId) => this.#targets(id, rows).length;
		const label = (id: FilesBulkId, text: string) => countedLabel(text, n(id), rows.length);
		const list: (SelectionAction & { id: FilesBulkId })[] = [
			{ id: "open", label: "Open", icon: "external", count: n("open") },
			{ id: "chat", label: "Add to a chat…", short: "Chat…", icon: "at", keep: true, count: n("chat") },
			{ id: "newfolder", label: "New folder with these", short: "New folder", icon: "folder", count: n("newfolder") },
			{ id: "folder", label: "Add to a folder…", short: "Folder…", icon: "folder", menu: true, expanded: this.picking?.id === "folder", count: n("folder") },
			{ id: "tag", label: "Tag…", short: "Tag", icon: "tag", menu: true, expanded: !!this.tagging, count: n("tag") },
			{ id: "tray", label: "Keep in the tray", short: "Tray", icon: "inbox", count: n("tray") },
			...this.#sharedModActions.map((name) => ({ id: `mod:${name}` as FilesBulkId, label: modActionLabel(name), more: true, count: n(`mod:${name}`) })),
			{ id: "project", label: "Add to a project…", short: "Project…", icon: "layers", menu: true, expanded: this.picking?.id === "project", count: n("project") },
			{ id: "pin", label: label("pin", "Pin"), icon: "pin", count: n("pin") },
			{ id: "move", label: label("move", "Move"), icon: "folder", menu: true, expanded: this.picking?.id === "move", count: n("move") },
			{ id: "delete", label: label("delete", "Delete"), icon: "trash", danger: true, keep: true, count: n("delete") },
			{ id: "unpin", label: label("unpin", "Unpin"), more: true, count: n("unpin") },
			{ id: "work", label: "New project from them", more: true, count: n("work") },
			{ id: "archive", label: label("archive", "Archive"), more: true, count: n("archive") },
			{ id: "restore", label: label("restore", "Restore"), more: true, count: n("restore") },
		];
		return list.filter((action) => rows.length > 0 && action.count === rows.length);
	});

	/** A press on the bar (or on its menu). */
	ask(action: string, anchor: HTMLElement): void {
		const id = action as FilesBulkId;
		const rows = this.#targets(id, this.picked);
		if (!rows.length) return;
		const session = this.#session;
		const sidebar = this.#sidebar();
		if (id === "project" || id === "move" || id === "folder") this.picking = this.picking?.id === id ? null : { id, anchor };
		else if (id === "tag") this.tagging = this.tagging ? null : { anchor };
		else if (id === "newfolder") void this.#newFolder(rows);
		else if (id === "open") {
			// One opens here; several open each in a tab of its own (a pane each once panes come, plan 9).
			if (rows.length === 1) window.location.assign(rows[0]!.href);
			else for (const row of rows) window.open(row.href, "_blank", "noopener");
		}
		else if (id === "tray") {
			tray.add(rows.map((row) => ({ ...this.linkOf(row)!, href: row.href, icon: row.icon, ref: this.ref(row) })));
			session.toast(`${files(rows.length)} kept in the tray`);
			this.selection.clear();
		} else if (id.startsWith("mod:")) this.preview = { action: id.slice(4), rows };
		else if (id === "delete") void this.#delete(rows);
		else if (id === "chat") {
			session.work?.open(rows.map((row) => this.ref(row)!).filter(Boolean));
		} else if (id === "pin" || id === "unpin") {
			for (const row of rows) {
				const ref = this.ref(row)!;
				if (id === "pin") session.pins.pin(ref);
				else session.pins.unpin(ref);
			}
			session.toast(`${id === "pin" ? "Pinned" : "Unpinned"} ${files(rows.length)}`);
			this.selection.clear();
		} else if (sidebar && (id === "work" || id === "archive" || id === "restore")) void this.#navEach(id, rows);
	}

	/** Runs a sidebar bulk action over rows of several sections, one section after the other. */
	async #navEach(id: "work" | "archive" | "restore", rows: FileRow[]): Promise<void> {
		const sidebar = this.#sidebar();
		if (!sidebar) return;
		const bySection = new Map<BulkSection, NavDoc[]>();
		for (const row of rows) if (row.nav && row.section) bySection.set(row.section, [...(bySection.get(row.section) ?? []), row.nav]);
		this.running = id;
		try {
			for (const [section, navs] of bySection) await sidebar.rowsBulk.run(id, section, navs);
		} finally {
			this.running = null;
		}
		this.selection.clear();
	}

	/** "Add to a project…": each selected row goes to that project, as a drop on its row would. */
	async toProject(project: { id: string; title: string; slug: string }): Promise<void> {
		const sidebar = this.#sidebar();
		const rows = this.#targets("project", this.picked);
		this.picking = null;
		if (!sidebar) return;
		const target: WorkRef = { kind: "project", id: project.id, label: project.title || project.slug };
		this.running = "project";
		try {
			for (const row of rows) await sidebar.items.attach(target, this.ref(row)!);
		} finally {
			this.running = null;
		}
		this.selection.clear();
	}

	/** "Add to a folder…": the selected rows are linked from the folder; they stay where they are. A new folder is made by name. */
	async toFolder(folder: { id: string } | { title: string }): Promise<void> {
		const entities = this.entities;
		const rows = this.#targets("folder", this.picked);
		this.picking = null;
		if (!entities) return;
		this.running = "folder";
		try {
			const id = "id" in folder ? folder.id : await entities.createFolder(folder.title);
			const ok = id ? await entities.addToFolder(id, rows.map((row) => this.linkOf(row)!)) : false;
			this.#session.toast(ok ? `${files(rows.length)} added to the folder` : "The folder could not be changed.", ok ? "default" : "error");
			if (ok) this.selection.clear();
		} finally {
			this.running = null;
		}
	}

	/** "New folder with these": a folder named for what is free ("New folder 2"), linking the rows; it opens. Nothing moves. */
	async #newFolder(rows: FileRow[]): Promise<void> {
		const entities = this.entities;
		if (!entities) return;
		const taken = new Set(entities.folders.map((f) => f.title));
		let title = "New folder";
		for (let n = 2; taken.has(title); n++) title = `New folder ${n}`;
		this.running = "newfolder";
		try {
			const id = await entities.createFolder(title);
			const ok = id ? await entities.addToFolder(id, rows.map((row) => this.linkOf(row)!)) : false;
			this.#session.toast(ok ? `${files(rows.length)} in “${title}”` : "The folder could not be made.", ok ? "default" : "error");
			if (ok) {
				this.selection.clear();
				this.folder = id;
			}
		} finally {
			this.running = null;
		}
	}

	/** "Tag…": the selected rows are marked with a tag, an existing one or a new one by name. */
	async toTag(tag: { id: string } | { title: string }): Promise<void> {
		const tags = this.tags;
		const rows = this.#targets("tag", this.picked);
		this.tagging = null;
		if (!tags || !rows.length) return;
		this.running = "tag";
		try {
			const ok = await tags.tag(tag, rows.map((row) => this.linkOf(row)!));
			this.#session.toast(ok ? `${files(rows.length)} tagged` : "The tag could not be changed.", ok ? "default" : "error");
			if (ok) this.selection.clear();
		} finally {
			this.running = null;
		}
	}

	/** Runs the previewed mod action once, with every row: one run on the mod's Runs tab. */
	async runPreview(): Promise<void> {
		const preview = this.preview;
		const ws = this.workspaceId;
		if (!preview || !ws) return;
		this.running = `mod:${preview.action}`;
		try {
			const result = await runModAction(ws, preview.action, preview.rows.map((row) => this.linkOf(row)!), this.#session.openContainerDto?.id);
			this.#session.toast(result.ok ? `${modActionLabel(preview.action)}: done for ${files(preview.rows.length)}` : (result.error ?? "It did not run."), result.ok ? "default" : "error");
			if (result.ok) this.selection.clear();
		} finally {
			this.running = null;
			this.preview = null;
		}
	}

	/** "Move": the selected uploads go into that project's files. */
	async moveTo(project: { slug: string }): Promise<void> {
		const rows = this.#targets("move", this.picked);
		this.picking = null;
		const files = this.#files;
		if (!files) return;
		this.running = "move";
		try {
			for (const row of rows) await files.transfer({ root: WORKSPACE, path: row.path! }, { scope: "container", container: project.slug }, true);
		} finally {
			this.running = null;
		}
		this.selection.clear();
	}

	/**
	 * Delete, without asking: docs and prototypes go now as the sidebar deletes them (Undo restores them in their
	 * document); sheets and uploads leave the list and are deleted when the toast's Undo is no longer offered.
	 */
	async #delete(rows: FileRow[]): Promise<void> {
		const sidebar = this.#sidebar();
		const store = this.#files;
		const parts: DeletePart[] = [];
		const failed: BulkFailure[] = [];
		this.running = "delete";
		try {
			const uploads = rows.filter((row) => row.path).map((row) => row.path!);
			if (uploads.length && store) {
				// A failure says so itself (WorkspaceFiles' error toast) and the uploads come back into the list.
				const commit = async ({ keepalive }: { keepalive: boolean }) => (await store.remove(WORKSPACE, uploads, { quiet: true, keepalive }), []);
				parts.push({ count: uploads.length, hides: uploads.map((path) => `upload:${path}`), commit });
			}
			const bySection = new Map<BulkSection, NavDoc[]>();
			for (const row of rows) if (row.nav && row.section) bySection.set(row.section, [...(bySection.get(row.section) ?? []), row.nav]);
			for (const [section, navs] of bySection) {
				const result = await sidebar?.rowsBulk.deleteParts(section, navs);
				parts.push(...(result?.parts ?? []));
				failed.push(...(result?.failed ?? []));
			}
		} finally {
			this.running = null;
		}
		const count = parts.reduce((all, part) => all + part.count, 0);
		if (count) this.selection.clear();
		undoDeletes.offer({ text: `${files(count)} deleted`, noun: files, parts, scope: this.base });
		if (failed.length) this.#session.toast(bulkSummary(count, failed, "Deleted", files), "error");
	}

	/** The open projects, for Add to a project… and Move. */
	get projects(): { id: string; title: string; slug: string }[] {
		return this.#session.containers.map((container) => ({ id: container.id, title: container.title || container.slug, slug: container.slug }));
	}

	// ── One row ─────────────────────────────────────────────────────────
	/** The ⋯ menu of a docs, prototype, sheet, repository or research row, as the sidebar gives it. */
	navMenu(row: FileRow | undefined) {
		const sidebar = this.#sidebar();
		// The row can be gone while its menu closes (a command that left the page): nothing to build then.
		if (!row?.nav || !sidebar) return null;
		return sidebar.items.menu(row.nav, () => (this.renaming = row.key));
	}

	rename(row: FileRow, title: string): void {
		this.renaming = null;
		const sidebar = this.#sidebar();
		if (row.nav && sidebar && title.trim() && title.trim() !== row.title) sidebar.items.rename(row.nav, title.trim());
	}

	/** An upload's own commands. */
	download(row: FileRow): void {
		if (row.path) this.downloadPath(row.path);
	}
	/** A file of the workspace by its path: an upload row, or a file search found. */
	downloadPath(path: string): void {
		this.#files?.download(WORKSPACE, path);
	}
	copyPath(row: FileRow): void {
		if (row.path) void this.#files?.copyPath(WORKSPACE, row.path);
	}
	togglePin(row: FileRow): void {
		const ref = this.ref(row);
		if (ref) this.#session.pins.toggle(ref);
	}
	isPinned(row: FileRow): boolean {
		const ref = this.ref(row);
		return !!ref && this.#session.pins.isPinned(ref);
	}
	/** An upload row's Delete: gone at once, with the toast's Undo. */
	remove(row: FileRow): void {
		void this.#delete([row]);
	}

	// ── Making ──────────────────────────────────────────────────────────
	/** "New file": what the workspace can make (doc, sheet, prototype), as the sidebar's New resource menu has it. */
	get makes(): { id: string; label: string; icon: IconName; onselect: () => void }[] {
		return this.#sidebar()?.newResource ?? [];
	}

	async upload(list: FileList | null): Promise<string | null> {
		return (await this.#files?.upload([...(list ?? [])])) ?? null;
	}

	get uploading(): boolean {
		return !!this.#files?.uploading;
	}
}

const ICON: Record<FileKind, IconName> = { doc: "note", prototype: "monitor", sheet: "sheet", repo: "repo", research: "search", upload: "file", project: "layers", chat: "chat", monitor: "activity", task: "check", folder: "folder", chart: "activity", entity: "puzzle" };
