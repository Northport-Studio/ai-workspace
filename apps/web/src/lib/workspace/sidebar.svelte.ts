/**
 * What the workspace's one sidebar lists: Projects by what they wait for, the open project unfolded under its row, and
 * Resources (docs, uploads, repositories, sheets and the rest), each kept live from the session. Its view and folds are
 * remembered per workspace in this browser. The sidebar component draws what this holds.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { acceptedBy, dropTargetOf, itemOfWorkRef, refFieldsOfItem, workRefOfItem, type NavDoc, type NavKindSection, type NavList, type NavSelectHow, type WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { sharedDocsOf } from "#lib/library/doc-share.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { pinKey, refOfPin } from "#lib/state/pins.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { registerNavDropTargets } from "./drop-targets.ts";
import { goalDocIds } from "./goal-docs.ts";
import { investigationHref, investigationOf } from "./investigations.ts";
import type { AttachTarget } from "./nav-attach.ts";
import { NavBulk, type BulkSection } from "./nav-bulk.svelte.ts";
import { prototypeProjects } from "#lib/prototypes/projects.ts";
import { goalRow, NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
import { NavTree } from "./nav-tree.svelte.ts";
import { newDoc } from "./new-doc.ts";
import { agentOf, needsYouRows } from "./place-lists.ts";
import { tabHref, type WorkspacePlace } from "./places.ts";
import { ProjectBulk } from "./project-bulk.svelte.ts";
import { nextStep, projectGroup, projectStatus, type ProjectGroup } from "./project-groups.ts";
import { recordVisit } from "./recent.svelte.ts";
import { ResourceTree } from "./resource-tree.svelte.ts";
import { Selection } from "./selection.svelte.ts";
import { relativeTime } from "./time.ts";

export type SidebarView = "projects" | "resources";

/** Rows that stand for no item of the workspace: not dragged, nothing dropped on them. */
const UNDRAGGABLE: ReadonlySet<string> = new Set(["view"]);
/** What a row of these kinds stands for takes nothing dropped on it. */
const NO_DROP: ReadonlySet<string> = new Set(["chat", "monitor", "app", "insight", "view", "file"]);
const NEEDS_INPUT = { label: "Needs input", tone: "warn" } as const;
const GROUPS: { id: NavKindSection["id"]; group: ProjectGroup; label: string }[] = [
	{ id: "needs_you", group: "needs_you", label: "Needs you" },
	{ id: "working", group: "running", label: "Working" },
	{ id: "ready", group: "review", label: "Ready" },
	{ id: "drafts", group: "drafts", label: "Drafts" },
];

/** The second line of a project's row: where it works, and where it stands. */
export function projectLine(container: ContainerDto): string {
	const repos = container.repos.filter((repo) => !repo.worktreeRemoved);
	const where = repos.length > 1 ? `${repos.length} repos` : repos[0] ? (repos[0].fullName.split("/").pop() ?? repos[0].fullName) : "";
	const group = projectGroup(container);
	const state = group === "needs_you" ? nextStep(container) : group === "running" ? `${agentOf(container)} working` : projectStatus(container).label.toLowerCase();
	return [where, state].filter(Boolean).join(", ");
}

/** Whether a project was made from an old chat and has had no message since. Until then it folds under Earlier. */
const isEarlier = (container: ContainerDto): boolean => !!(container as ContainerDto & { convertedAt?: string | null }).convertedAt;

export class SidebarState {
	#session: WorkspaceSession;
	#base: () => string;
	#place: () => WorkspacePlace;
	#viewKey: string;
	#fileFor: string | null = null;

	readonly tree: NavTree;
	readonly files: ResourceTree;
	view = $state<SidebarView>("projects");
	mine = $state(false);
	query = $state("");
	/** ⌘/Ctrl-click, Shift-click and a long press: the projects selected, or the rows of one other section. */
	readonly selection = new Selection();
	readonly rows = new Selection();
	rowsSection = $state<BulkSection | null>(null);
	picking = $state(false);
	/** Files changed in the open project's worktrees: repository slug to paths. */
	changedFiles = $state.raw<Record<string, string[]>>({});

	readonly items: NavItemActions;
	readonly bulk: ProjectBulk;
	readonly rowsBulk: NavBulk;

	constructor(session: WorkspaceSession, base: () => string, place: () => WorkspacePlace, onnavigate: (href: string) => Promise<unknown>) {
		this.#session = session;
		this.#base = base;
		this.#place = place;
		const id = session.workspace!.id;
		this.tree = new NavTree(id);
		this.files = new ResourceTree(id, base);
		// Made here, not on first read: state made while a derived runs is not followed by that derived, and the list would stay empty.
		sourcesOf(id);
		sharedDocsOf(id);
		this.#viewKey = `yard:sidebar-view:${id}`;
		try {
			if (localStorage.getItem(this.#viewKey) === "resources") this.view = "resources";
		} catch {
			// Not remembered, then.
		}
		this.items = new NavItemActions(session, base(), onnavigate);
		this.bulk = new ProjectBulk(session, this.selection);
		this.rowsBulk = new NavBulk(session, this.items, () => this.rows.clear());
		registerNavDropTargets((kind, targetId, item) => this.items.attach(this.items.targetRef(kind as AttachTarget, targetId), workRefOfItem(item) ?? (refFieldsOfItem(item) as WorkRef)));
	}

	setView(view: SidebarView): void {
		this.view = view;
		try {
			localStorage.setItem(this.#viewKey, view);
		} catch {
			// Not remembered, then.
		}
	}

	get #sharedDocs() {
		return sharedDocsOf(this.#session.workspace!.id);
	}
	get #sources() {
		return sourcesOf(this.#session.workspace!.id);
	}

	/** A filter looks through every repository's files. Called from a component's effect. */
	readFilterFiles(): void {
		if (this.view === "resources" && this.query.trim()) this.files.loadAll(this.#sources.repos.map(({ repo }) => ({ id: repo.id, slug: repo.slug })));
	}

	/** What keeps the lists live while the sidebar is on screen. Called from a component's effect. */
	use(): () => void {
		const stops = [this.#sharedDocs.use(), this.#sources.use(), this.#session.attention.start()];
		return () => stops.forEach((stop) => stop?.());
	}

	#asking(kind: "doc" | "prototype" | "research" | "canvas", id: string) {
		return this.#session.attention.needsInput(kind, id) ? NEEDS_INPUT : undefined;
	}

	/** The library on screen, when a page of it is. */
	get #screen() {
		const place = this.#place();
		return place === "sheet" || place === "uploads" || place === "prototype" ? this.#session.library : null;
	}

	/** The open projects a prototype is in: from its canvas when its docs are on screen, else from what each project links. */
	#projectsOf(prototypeId: string): Set<string> {
		const screen = this.#screen;
		const session = this.#session;
		if (screen?.library.canvas.byId.has(prototypeId)) return new Set(prototypeProjects(screen.library.canvas, prototypeId).filter((p) => p.state === "active").map((p) => p.id));
		return new Set(session.containers.filter((container) => container.links?.includes(prototypeId)).map((container) => container.id));
	}

	/** The prototype on screen, and the projects it is in: their rows are outlined and marked while it is shown. */
	readonly #shownPrototype = $derived.by(() => {
		const screen = this.#screen;
		const id = this.#place() === "prototype" ? screen?.prototypeId : null;
		if (!id || !screen) return null;
		const block = screen.library.canvas.byId.get(id);
		return { title: (block && screen.library.titleOf(block)) || "The prototype", projects: this.#projectsOf(id) };
	});

	/** Every doc, prototype, investigation and canvas of the workspace; docs on screen are read from their page. */
	readonly sections = $derived.by(() => {
		const session = this.#session;
		const base = this.#base();
		const sheets = session.sheets;
		const place = this.#place();
		const screen = this.#screen;
		const docs: NavDoc[] = [];
		const prototypes: NavDoc[] = [];
		const research: NavDoc[] = [];
		const canvases: NavDoc[] = [];
		for (const sheet of sheets?.investigations ?? []) {
			const item = investigationOf(sheet, sheets);
			if (item) research.push({ id: item.sheetId, title: item.title, href: investigationHref(base, item, sheets), icon: "search", kind: "research", current: place === "sheet" && (item.docId ? !!screen && screen.library.docId === item.docId : session.sheetId === item.sheetId), running: item.state === "running", note: this.#asking("research", item.sheetId), card: { kind: "Project", title: item.title, text: item.error ?? undefined, facts: [{ label: "State", value: item.state === "running" ? "Working" : item.state === "failed" ? "Failed" : "Finished" }] }, menu: true });
		}
		for (const sheet of sheets?.canvases ?? []) {
			if (sheet.id) canvases.push({ id: sheet.id, title: sheet.name || "Canvas", href: tabHref(base, sheet.id), icon: "grid", kind: "canvas", current: place === "sheet" && session.sheetId === sheet.id, note: this.#asking("canvas", sheet.id), card: { kind: "Canvas", title: sheet.name || "Canvas", links: [{ label: "Open canvas", href: tabHref(base, sheet.id) }] }, menu: true });
		}
		const library = sheets?.library ?? { docs: [], prototypes: [] };
		const openHome = screen ? screen.library.host.homeId() : undefined;
		for (const home of sheets?.docHomes.map((sheet) => sheet.id) ?? [null]) {
			const isOpen = openHome === home && !!screen;
			// The page's own copy of the lists is empty until its document has synced: the rows the sidebar holds stay until then.
			const synced = isOpen && screen!.library.canvas.sync === "synced";
			const held = { docs: library.docs.filter((doc) => doc.sheetId === home), prototypes: library.prototypes.filter((row) => row.sheetId === home) };
			const liveDocs = synced && (screen!.library.docs.length > 0 || held.docs.length === 0);
			const livePrototypes = synced && (screen!.library.canvas.blocks.some((block) => block.type === "prototype") || held.prototypes.length === 0);
			const docOpen = isOpen && !screen!.onUploads && !screen!.away ? screen!.library.docId : null;
			const prototypeOpen = isOpen ? screen!.prototypeId : null;
			const homeDocs = liveDocs ? libraryDocsProps(screen!).docs : held.docs.map((doc): NavDoc => ({ id: doc.id, title: doc.title, href: libraryHref(base, home, { doc: doc.id }), icon: "file-text", current: doc.id === docOpen, untitled: doc.untitled, archived: doc.archived, menu: true }));
			const homePrototypes = livePrototypes ? prototypeRows(screen!, base) : held.prototypes.map((row): NavDoc => ({ id: row.id, title: row.title, href: prototypeHref(base, home, row.id), icon: "monitor", kind: "prototype", current: row.id === prototypeOpen, archived: row.archived, menu: true }));
			const docInfo = new Map(held.docs.map((doc) => [doc.id, doc]));
			const prototypeInfo = new Map(held.prototypes.map((row) => [row.id, row]));
			for (const doc of homeDocs) {
				const info = docInfo.get(doc.id);
				const created = info?.createdAt ? relativeTime(info.createdAt) : "";
				docs.push({ ...doc, sheetId: home, note: doc.note ?? this.#asking("doc", doc.id), ...(this.#sharedDocs.has(doc.id) ? { mark: { icon: "globe" as const, label: "Anyone with the link can view" } } : {}), card: { kind: "Doc", title: doc.title, text: info?.excerpt || undefined, facts: created ? [{ label: "Created", value: created }] : [] } });
			}
			for (const row of homePrototypes) {
				const info = prototypeInfo.get(row.id);
				prototypes.push({ ...row, running: livePrototypes ? row.running : session.attention.working("prototype", row.id), sheetId: home, note: row.note ?? this.#asking("prototype", row.id), ...(this.#projectsOf(row.id).size > 0 ? { mark: { icon: "layers" as const, label: "In a project" } } : {}), card: { kind: "Prototype", title: row.title, image: info?.image ?? undefined, facts: info ? [{ label: "Round", value: String(info.round) }] : [] } });
			}
		}
		return { docs, prototypes, research, canvases };
	});

	readonly openProject = $derived.by(() => (this.#place() === "project" ? this.#session.openContainerDto : null));

	/** The open project's parts, drawn under its row: its worktrees with what changed in them, its files, report.md, its output. */
	#projectChildren(container: ContainerDto): NavDoc[] {
		const href = this.#session.containerHref(container.slug);
		const worktrees = container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved);
		const here = `${page.url.pathname}${page.url.search}`;
		const row = (id: string, title: string, to: string, icon: NavDoc["icon"], depth: number, mono = true): NavDoc => ({ id: `${container.id}:${id}`, title, href: to, icon, kind: "view", depth, mono, current: here === to });
		const children: NavDoc[] = [];
		for (const repo of worktrees) {
			const root = `${href}?tab=files&root=${encodeURIComponent(repo.slug)}`;
			children.push(row(`worktree:${repo.slug}`, repo.fullName.split("/").pop() ?? repo.slug, root, "branch", 1));
			for (const path of this.changedFiles[repo.slug] ?? []) children.push(row(`file:${repo.slug}:${path}`, path.split("/").pop() ?? path, `${root}&path=${encodeURIComponent(path)}`, "file", 2));
		}
		for (const thread of this.threads) {
			const running = thread.status === "running";
			children.push({ ...row(`thread:${thread.id}`, thread.title ?? "A thread", href, running ? "loader" : "chat", 1, false), onselect: () => this.#session.chats.tabs(container.id).select(thread.id), note: running ? { label: "Working", tone: "neutral" as const } : undefined, ...(running ? { onstop: () => void this.#stopThread(thread.id) } : {}) });
		}
		children.push(row("files", "All files", `${href}?tab=files`, "folder", 1, false));
		if (container.reportAt) children.push(row("report", "report.md", href, "file-text", 1));
		children.push(row("output", "Output", `${href}?tab=apps`, "monitor", 1, false));
		return children;
	}

	/** The child threads of the chat shown in the open project, drawn under the project. */
	threads = $state.raw<{ id: string; title: string | null; status: string }[]>([]);

	async readThreads(chatId: string | null): Promise<void> {
		if (!chatId) return void (this.threads = []);
		try {
			const { children } = await unwrap(api.GET("/v1/chats/{id}/children", { params: { path: { id: chatId } } }));
			this.threads = children.filter((child) => child.kind === "child").map((child) => ({ id: child.id, title: child.title, status: child.status }));
		} catch {
			// The rows are a help: the chat says what the threads are.
			this.threads = [];
		}
	}

	async #stopThread(id: string): Promise<void> {
		try {
			await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id } } }));
			await this.readThreads(this.#session.chat?.id ?? null);
		} catch {
			this.#session.toast("The thread could not be stopped.", "error");
		}
	}

	/** What changed in the open project's worktrees: read when it opens and again as its numbers change. */
	async readChangedFiles(container: ContainerDto | null): Promise<void> {
		const worktrees = container?.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved && repo.checkedOut !== false) ?? [];
		const key = container ? `${container.id}:${worktrees.map((repo) => `${repo.slug}+${repo.additions}-${repo.deletions}`).join()}` : null;
		if (key === this.#fileFor) return;
		this.#fileFor = key;
		if (!container || !this.#session.runnerOnline) return void (this.changedFiles = {});
		const found: Record<string, string[]> = {};
		await Promise.all(
			worktrees.map(async (repo) => {
				try {
					const params = { path: { ws: this.#session.workspace!.id }, query: { scope: "worktree" as const, container: container.slug, repo: repo.slug, target: `base:${repo.base}` } };
					const files = await unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params }));
					found[repo.slug] = files.files.map((file) => file.path);
				} catch {
					// The rows are a help; the Changes tab says what went wrong.
				}
			}),
		);
		if (this.#fileFor === key) this.changedFiles = found;
	}

	/** Every open project as a row, with its state as the row's mark. */
	readonly #projectEntries = $derived.by(() => {
		const session = this.#session;
		const open = this.openProject;
		return session.containers.map((container) => {
			const base = projectRow(session, container, open?.id === container.id);
			const status = projectStatus(container);
			const row: NavDoc = {
				...base,
				detail: projectLine(container),
				note: undefined,
				running: false,
				status: { label: status.label, tone: status.tone },
				unfolds: open?.id === container.id ? "open" : "folded",
				selected: this.selection.has(container.id),
				pinned: this.#pinnedKeys.has(`project:${container.id}`),
				children: open?.id === container.id ? this.#projectChildren(container) : undefined,
				...(this.#shownPrototype?.projects.has(container.id) ? { related: true, mark: { icon: "monitor" as const, label: `${this.#shownPrototype.title} is on screen` } } : {}),
			};
			return { container, row };
		});
	});

	readonly projectIds = $derived(this.#projectEntries.map((entry) => entry.container.id));
	readonly picked = $derived(this.selection.ordered(this.projectIds).map((id) => this.#session.containers.find((container) => container.id === id)!).filter(Boolean));

	// ── Pins ────────────────────────────────────────────────────────────
	readonly #pinList = $derived.by(() => preferences.value.pins?.[this.#session.workspace!.id] ?? []);
	readonly #pinnedKeys = $derived.by(() => new Set(this.#pinList.filter((pin) => !pin.ref).map(pinKey)));

	readonly repoRows = $derived.by<NavDoc[]>(() => {
		const base = this.#base();
		return this.#sources.repos.map(({ repo }) => {
			const name = repo.fullName.split("/").pop() ?? repo.fullName;
			const href = `${base}/repos/${encodeURIComponent(repo.slug)}`;
			const key = `${repo.id}:`;
			const needle = this.query.trim().toLowerCase();
			const open = !!needle || this.files.isOpen(key);
			return { unfolds: open ? ("open" as const) : ("folded" as const), onselect: () => this.files.toggle(key, repo.slug), children: open ? this.files.rows({ id: repo.id, slug: repo.slug }, needle) : undefined, id: repo.id, title: name, href, icon: "repo" as const, kind: "repo" as const, menu: true, mono: true, pinned: this.#pinnedKeys.has(`repo:${repo.id}`), ref: { kind: "repo" as const, id: repo.id, repoId: repo.id, label: name }, card: { kind: "Repository", title: repo.fullName, facts: [{ label: "Default branch", value: repo.defaultBranch ?? "main" }], links: [{ label: "Browse files", href }] } };
		});
	});

	/** The person's pins as rows; a pin whose target is gone is left out. */
	readonly #pinnedRows = $derived.by<NavDoc[]>(() => {
		const { docs, prototypes, research } = this.sections;
		const base = this.#base();
		const sheets = this.#session.sheets;
		const projects = this.#projectEntries.map((entry) => entry.row);
		const rows: NavDoc[] = [];
		for (const pin of this.#pinList) {
			if (pin.kind === "repo") {
				const row = this.repoRows.find((item) => item.id === pin.id);
				if (row) {
					const at = pin.ref ? `@${pin.ref.type}:${pin.ref.number ?? pin.ref.name}` : "";
					rows.push({ ...row, id: `${row.id}${at}`, pinned: true, ref: refOfPin(pin), ...(pin.ref ? { note: { label: pin.ref.type === "pr" ? `#${pin.ref.number ?? pin.ref.name}` : pin.ref.name } } : {}) });
				}
				continue;
			}
			const list = pin.kind === "doc" ? docs : pin.kind === "prototype" ? prototypes : pin.kind === "project" ? projects : pin.kind === "research" ? research : null;
			if (list) {
				const row = list.find((item) => item.id === pin.id);
				if (row && !row.archived) rows.push({ ...row, pinned: true, children: undefined });
			} else if (pin.kind === "file" && pin.path) {
				rows.push({ id: `file:${pin.path}`, title: pin.label || pin.path.split("/").pop() || pin.path, href: `${base}/files?path=${encodeURIComponent(pin.path)}`, icon: "file", kind: "file", mono: true, pinned: true, menu: true, ref: refOfPin(pin) });
			} else if (pin.kind === "block" && sheets?.byId(pin.sheetId ?? null)) {
				rows.push({ id: `block:${pin.id}`, title: pin.label || "Block", href: tabHref(base, pin.sheetId ?? null), icon: "square-dashed", kind: "block", pinned: true, menu: true, ref: refOfPin(pin) });
			}
		}
		return rows;
	});

	// ── Goals ───────────────────────────────────────────────────────────
	readonly goalRows = $derived.by<NavDoc[]>(() => {
		const base = this.#base();
		const path = page.url.pathname;
		const open = path.startsWith(`${base}/g/`) ? decodeURIComponent(path.slice(base.length + 3).split("/")[0] ?? "") : null;
		return (this.#session.goals?.items ?? []).map((goal) => goalRow(base, goal, goal.id === open || goal.slug === open));
	});

	/** What waits for you beyond the projects: goals, things whose chat asks something, conflicts. */
	readonly #waiting = $derived.by<NavDoc[]>(() => {
		const session = this.#session;
		const { docs, prototypes, research, canvases } = this.sections;
		const waiting: { row: NavDoc; kind: string; why: string }[] = [];
		for (const goal of session.goals?.items ?? []) {
			const row = this.goalRows.find((entry) => entry.id === goal.id);
			if (row && goal.needsYou) waiting.push({ row, kind: "Goal", why: goal.openQuestion ?? "waits for you" });
		}
		const asked = (rows: NavDoc[], kind: string) => rows.filter((row) => row.note === NEEDS_INPUT && !row.archived).map((row) => ({ row, kind, why: "waits for an answer" }));
		waiting.push(...asked(prototypes, "Prototype"), ...asked(docs, "Doc"), ...asked(research, "Project"), ...asked(canvases, "Canvas"));
		const rows = needsYouRows(waiting);
		const conflicts = session.conflicts?.count ?? 0;
		if (conflicts > 0) rows.push({ id: "conflicts", title: `${conflicts} conflict${conflicts === 1 ? "" : "s"}`, href: session.conflictsHref(), icon: "alert", kind: "view", detail: "Two changes to one file", dot: "danger" });
		return rows;
	});

	/** How many things wait for the person: the mark on a phone's ☰. */
	readonly needsYou = $derived(this.#projectEntries.filter((entry) => projectGroup(entry.container) === "needs_you").length + this.#waiting.length);

	// ── The two lists ───────────────────────────────────────────────────
	readonly #projectsList = $derived.by<NavList>(() => {
		const me = auth.user?.id ?? null;
		const entries = this.mine ? this.#projectEntries.filter((entry) => entry.container.createdBy?.id === me) : this.#projectEntries;
		const earlier = entries.filter((entry) => isEarlier(entry.container));
		const current = entries.filter((entry) => !isEarlier(entry.container));
		const sections: NavKindSection[] = [];
		const pinned = this.#pinnedRows.filter((row) => row.kind === "project");
		if (pinned.length && !this.tree.isHidden("pinned")) sections.push({ id: "pinned", label: "Pinned", items: pinned, folded: this.tree.folded("pinned") });
		for (const { id, group, label } of GROUPS) {
			const items = current.filter((entry) => projectGroup(entry.container) === group).map((entry) => entry.row);
			const extra = id === "needs_you" ? this.#waiting : [];
			if (items.length || extra.length) sections.push({ id, label, items: [...items, ...extra], folded: this.tree.folded(id) });
		}
		if (earlier.length) sections.push({ id: "earlier", label: "Earlier", items: earlier.map((entry) => entry.row), folded: this.tree.folded("earlier") });
		return { id: "work", title: "Projects", sections, links: [{ id: "closed", label: "Closed projects", href: `${this.#base()}/projects?closed=1` }], empty: this.mine ? "None of your projects is open" : "No open projects" };
	});

	readonly #resourcesList = $derived.by<NavList>(() => {
		const session = this.#session;
		const base = this.#base();
		const { docs, prototypes, research, canvases } = this.sections;
		const goalDocs = goalDocIds(session.goals?.ownDocs);
		const needle = this.query.trim().toLowerCase();
		const mark = (rows: NavDoc[], kind: string) => rows.map((row) => (this.#pinnedKeys.has(`${kind}:${row.id}`) ? { ...row, pinned: true } : row));
		const place = this.#place();
		const link = (id: string, title: string, href: string, icon: NavDoc["icon"], current: boolean): NavDoc => ({ id, title, href, icon, kind: "view", current });
		const uploads: NavDoc[] = [link("uploads", "All uploads", `${base}/uploads`, "upload", place === "uploads"), link("files", "Workspace files", `${base}/files`, "folder", place === "files")];
		const pinned = this.#pinnedRows.filter((row) => row.kind !== "project");
		const all: NavKindSection[] = [
			...(pinned.length ? [{ id: "pinned" as const, label: "Pinned", items: pinned, folded: this.tree.folded("pinned") }] : []),
			{ id: "docs", label: "Docs", items: mark(docs.filter((doc) => !goalDocs.has(doc.id)), "doc"), folded: this.tree.folded("docs"), empty: "No docs yet" },
			{ id: "uploads", label: "Uploads", items: uploads, folded: this.tree.folded("uploads") },
			{ id: "repos", label: "Repositories", items: this.repoRows, folded: this.tree.folded("repos"), empty: "No repositories yet" },
			{ id: "canvases", label: "Sheets", items: canvases, folded: this.tree.folded("canvases"), empty: "No sheets yet" },
			{ id: "prototypes", label: "Prototypes", items: mark(prototypes, "prototype"), folded: this.tree.folded("prototypes"), empty: "No prototypes yet", more: { label: "All prototypes", href: `${base}/prototypes` } },
			...(research.length ? [{ id: "research" as const, label: "Research", items: mark(research, "research"), folded: this.tree.folded("research") }] : []),
			...(this.goalRows.length ? [{ id: "goals" as const, label: "Goals", items: this.goalRows, folded: this.tree.folded("goals") }] : []),
		];
		const sections = this.tree
			.sorted(all)
			.filter((section) => !this.tree.isHidden(section.id))
			.map((section) => (needle ? { ...section, items: section.items.filter((item) => item.title.toLowerCase().includes(needle) || (section.id === "repos" && item.children?.some((child) => child.kind !== "view" || !!child.children))), folded: false, more: undefined } : section));
		const canStart = session.canEdit && !!session.work;
		const canvasMade = session.canEdit && !!session.sheets;
		return {
			id: "library",
			title: "Resources",
			filter: { placeholder: "Filter resources", value: this.query, oninput: (value) => (this.query = value) },
			addLabel: "New resource",
			addMenu: [
				...(session.canEdit && session.sheets?.loaded ? [{ id: "doc", label: "New doc", icon: "file-text" as const, onselect: () => void newDoc(session, base) }] : []),
				...(canvasMade ? [{ id: "canvas", label: "New sheet", icon: "grid" as const, onselect: () => void this.newCanvas() }] : []),
				...(canStart ? [{ id: "prototype", label: "New prototype", icon: "square-dashed" as const, onselect: () => session.work?.start({ mode: "prototype" }) }] : []),
				...(canStart ? [{ id: "goal", label: "Set a goal", icon: "target" as const, onselect: () => session.work?.start({ mode: "goal" }) }] : []),
			],
			sections,
			empty: "Nothing here yet",
		};
	});

	async newCanvas(): Promise<void> {
		const sheets = this.#session.sheets;
		if (!sheets) return;
		try {
			const made = await sheets.create("Canvas");
			await goto(tabHref(this.#base(), made.id));
		} catch (error) {
			this.#session.toast(error instanceof Error ? error.message : "The sheet could not be created", "error");
		}
	}

	/** The list on screen, with the rows selected marked. */
	readonly list = $derived.by<NavList>(() => {
		const list = this.view === "projects" ? this.#projectsList : this.#resourcesList;
		const once = (rows: NavDoc[]) => rows.filter((row, at) => rows.findIndex((other) => other.id === row.id) === at);
		return { ...list, sections: list.sections.map((section) => ({ ...section, items: once(section.items).map((item) => (section.id === this.rowsSection && this.rows.has(item.id) ? { ...item, selected: true } : item)) })) };
	});

	readonly rowsOrder = $derived(this.list.sections.find((section) => section.id === this.rowsSection)?.items ?? []);
	readonly rowsPicked = $derived(this.rows.ordered(this.rowsOrder.map((item) => item.id)).map((id) => this.rowsOrder.find((item) => item.id === id)!).filter(Boolean));
	readonly selecting = $derived(!this.picking ? null : this.picked.length ? ("projects" as const) : this.rowsPicked.length ? this.rowsSection : null);

	select(item: NavDoc, how: NavSelectHow, section: NavKindSection["id"] | null): void {
		if (how === "pick") this.picking = true;
		if (!section || section === "projects" || item.kind === "project") {
			this.rows.clear();
			const open = this.openProject?.id ?? null;
			if (how === "range") this.selection.range(this.projectIds, item.id, open);
			else if (how === "pick") this.selection.toggle(item.id);
			else this.selection.toggle(item.id, this.projectIds, open);
			return;
		}
		this.selection.clear();
		if (this.rowsSection !== section) this.rows.clear();
		this.rowsSection = section;
		const order = this.rowsOrder.map((row) => row.id);
		const open = this.rowsOrder.find((row) => row.current)?.id ?? null;
		if (how === "range") this.rows.range(order, item.id, open);
		else if (how === "pick") this.rows.toggle(item.id);
		else this.rows.toggle(item.id, order, open);
	}

	/** Keeps the selection to what is listed, and records the item on screen as a visit. Called from a component's effect. */
	sync(): void {
		this.selection.prune(this.projectIds);
		this.rows.prune(this.rowsOrder.map((item) => item.id));
		if (!this.picked.length && !this.rowsPicked.length) this.picking = false;
	}

	/** The item on screen: Pick up lists it. */
	recordCurrent(): void {
		const { docs, prototypes, research } = this.sections;
		const workspace = this.#session.workspace!.id;
		const open = this.openProject;
		if (open) recordVisit({ kind: "project", id: open.id, workspace, title: open.title });
		for (const [kind, rows] of [["doc", docs], ["prototype", prototypes], ["research", research]] as const) {
			const row = rows.find((item) => item.current);
			if (row) recordVisit({ kind, id: row.id, workspace, title: row.title });
		}
	}

	/** The section of the item on screen unfolds, once. */
	reveal(): void {
		const { docs, prototypes, research, canvases } = this.sections;
		const lists = { docs, prototypes, research, canvases } as const;
		let found: [NavKindSection["id"], string] | null = null;
		for (const kind of ["docs", "prototypes", "research", "canvases"] as const) {
			const row = lists[kind].find((item) => item.current);
			if (row) found = [kind, row.id];
		}
		this.tree.reveal(found?.[0] ?? null, found?.[1] ?? null);
	}

	draggable = (item: NavDoc): boolean => (!!item.menu || !!item.ref) && !this.goalRows.some((goal) => goal.id === item.id) && !UNDRAGGABLE.has(item.kind ?? "doc");
	attachable = (target: NavDoc): boolean => !NO_DROP.has(target.kind ?? "doc") && !!dropTargetOf(target.kind ?? "doc");

	/** A drop on a row, through the row kind's registered target: what it takes goes to its natural place, a refusal says why. */
	async drop(target: NavDoc, ref: WorkRef): Promise<void> {
		const kind = target.kind ?? "doc";
		const { items: taken, refusal } = acceptedBy(kind, target.id, [itemOfWorkRef(ref)]);
		if (!taken.length) return this.#session.toast(refusal ?? "That cannot be dropped here.", "error");
		await dropTargetOf(kind)?.quick(taken, { targetId: target.id });
	}
}
