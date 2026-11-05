/**
 * What the workspace's one sidebar lists, in three panes: Workspace (the overview), Projects (one list, by what they wait
 * for) and Resources (folders of Recent, docs, prototypes, sheets, repositories and research), each kept live from the
 * session. Pane folds, sizes and folder folds are remembered per workspace in this browser. The sidebar component draws them.
 */
import { getContext, setContext, untrack } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { acceptedBy, dropTargetOf, itemOfWorkRef, refFieldsOfItem, workRefOfItem, type NavDoc, type NavKindSection, type NavPane, type NavSelectHow, type WorkRef } from "@yard/shared/ui";
import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { sharedDocsOf } from "#lib/library/doc-share.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { blockHome, pinKey, refOfPin, resolvePins, type PinTarget, type ResolvedPins } from "#lib/state/pins.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { registerNavDropTargets } from "./drop-targets.ts";
import { goalDocIds } from "./goal-docs.ts";
import { investigationHref, investigationOf } from "./investigations.ts";
import type { AttachTarget } from "./nav-attach.ts";
import { counting, NavBulk, type BulkSection } from "./nav-bulk.svelte.ts";
import { prototypeProjects } from "#lib/prototypes/projects.ts";
import { goalRow, NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
import { NavTree, type NavItemId, type PaneId } from "./nav-tree.svelte.ts";
import { listFor } from "./recent.ts";
import { queueEntries } from "#lib/container/merge-queue.ts";
import { newDoc } from "./new-doc.ts";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { agentOf, needsYouRows } from "./place-lists.ts";
import { tabHref, type WorkspacePlace } from "./places.ts";
import { bulkActions, ProjectBulk } from "./project-bulk.svelte.ts";
import { nextStep, projectGroup, projectStatus, SIDEBAR_SECTIONS } from "./project-groups.ts";
import { recordVisit } from "./recent.svelte.ts";
import { Selection } from "./selection.svelte.ts";
import { relativeTime } from "./time.ts";
import { actsOnSelection } from "./selection-menu.ts";
import type { SelectionAction } from "@yard/shared/ui";
import { actionsOf } from "#lib/actions/store.svelte.ts";
import { actionIcon } from "#lib/actions/rows.ts";

/** Rows that stand for no item of the workspace: not dragged, nothing dropped on them. */
const UNDRAGGABLE: ReadonlySet<string> = new Set(["view"]);
/** What a row of these kinds stands for takes nothing dropped on it. */
const NO_DROP: ReadonlySet<string> = new Set(["chat", "monitor", "app", "insight", "view", "file", "action"]);
const NEEDS_INPUT = { label: "Needs input", tone: "warn" } as const;
/** Recent lists at most this many rows. */
const RECENT_ROWS = 20;
/** A folder of Resources lists this many rows (and the one on screen) before "Show all". */
const FOLDER_ROWS = 8;
const FOLDER_LABEL: Record<NavItemId, string> = { docs: "Docs", prototypes: "Prototypes", canvases: "Sheets", repos: "Repos", research: "Research" };
const FOLDER_EMPTY: Record<NavItemId, string> = { docs: "No docs yet", prototypes: "No prototypes yet", canvases: "No sheets yet", repos: "No repositories yet", research: "No research yet" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ACTIONS_OPEN_KEY = "yard:sidebar-actions";

/** Whether the person left the Actions row unfolded in this browser; null when they never folded or unfolded it. */
function readActionsOpen(workspaceId: string): boolean | null {
	try {
		const stored = localStorage.getItem(`${ACTIONS_OPEN_KEY}:${workspaceId}`);
		return stored === null ? null : stored === "1";
	} catch {
		return null;
	}
}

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

	readonly tree: NavTree;
	mine = $state(false);
	query = $state("");
	/** Resources' filter field is out. */
	filtering = $state(false);
	/** ⌘/Ctrl-click, Shift-click and a long press: the projects selected, or the rows of one other section. */
	readonly selection = new Selection();
	readonly rows = new Selection();
	rowsSection = $state<BulkSection | null>(null);
	picking = $state(false);
	/** The row of a doc just made by Docs' "+": its name is typed in at once. */
	renaming = $state<string | null>(null);

	readonly items: NavItemActions;
	readonly bulk: ProjectBulk;
	readonly rowsBulk: NavBulk;

	constructor(session: WorkspaceSession, base: () => string, place: () => WorkspacePlace, onnavigate: (href: string) => Promise<unknown>) {
		this.#session = session;
		this.#base = base;
		this.#place = place;
		const id = session.workspace!.id;
		this.tree = new NavTree(id);
		// Made here, not on first read: state made while a derived runs is not followed by that derived, and the list would stay empty.
		sourcesOf(id);
		sharedDocsOf(id);
		actionsOf(id);
		this.actionsOpen = readActionsOpen(id);
		this.items = new NavItemActions(session, base(), onnavigate);
		this.bulk = new ProjectBulk(session, this.selection);
		this.rowsBulk = new NavBulk(session, this.items, () => this.rows.clear());
		registerNavDropTargets((kind, targetId, item) => this.items.attach(this.items.targetRef(kind as AttachTarget, targetId), workRefOfItem(item) ?? (refFieldsOfItem(item) as WorkRef)));
	}

	get #sharedDocs() {
		return sharedDocsOf(this.#session.workspace!.id);
	}
	get #sources() {
		return sourcesOf(this.#session.workspace!.id);
	}

	/** What keeps the lists live while the sidebar is on screen. Called from a component's effect. */
	use(): () => void {
		const pins = this.#session.pins;
		const stops = [this.#sharedDocs.use(), this.#sources.use(), this.#session.attention.start(), pins.resolveWith(() => this.resolvedPins), actionsOf(this.#session.workspace!.id).use()];
		// A pin found in another document than it names (its board tab was merged) is stored with that document, once.
		stops.push(
			$effect.root(() => {
				$effect(() => {
					const corrected = this.resolvedPins.corrected;
					untrack(() => pins.heal(corrected));
				});
			}),
		);
		return () => stops.forEach((stop) => stop?.());
	}

	#asking(kind: "doc" | "prototype" | "research" | "canvas", id: string) {
		return this.#session.attention.needsInput(kind, id) ? NEEDS_INPUT : undefined;
	}

	/** The library on screen, when a page of it is. */
	get #screen() {
		const place = this.#place();
		return place === "sheet" || place === "prototype" ? this.#session.library : null;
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
			const docOpen = isOpen && !screen!.away ? screen!.library.docId : null;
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
				// A finished project can be waiting for an answer too: its badge elsewhere says Done, its row here says so.
				// A failed one carries why ("Setup failed: …") as its tooltip and accessible name.
				status: container.agentState === "awaiting_input" ? NEEDS_INPUT : { label: status.label, tone: status.tone, spin: projectGroup(container) === "running", ...(container.agentState === "error" && container.error ? { title: container.error } : {}) },
				selected: this.selection.has(container.id),
				pinned: this.#pinnedKeys.has(`project:${container.id}`),
				...(this.#shownPrototype?.projects.has(container.id) ? { related: true, mark: { icon: "monitor" as const, label: `${this.#shownPrototype.title} is on screen` } } : {}),
			};
			return { container, row };
		});
	});

	readonly projectIds = $derived(this.#projectEntries.map((entry) => entry.container.id));
	/** Every open project's row (the context box attaches to them). */
	readonly projectRows = $derived(this.#projectEntries.filter((entry) => entry.container.status !== "done").map((entry) => entry.row));
	readonly picked = $derived(this.selection.ordered(this.projectIds).map((id) => this.#session.containers.find((container) => container.id === id)!).filter(Boolean));

	// ── Pins ────────────────────────────────────────────────────────────
	readonly #pinList = $derived.by(() => preferences.value.pins?.[this.#session.workspace!.id] ?? []);
	readonly #pinnedKeys = $derived.by(() => new Set(this.#pinList.filter((pin) => !pin.ref).map(pinKey)));

	/** The mounted repositories: id, slug and default branch, for what is read about them beyond the list (the hover card). */
	get mountedRepos(): { id: string; slug: string; main: string }[] {
		return this.#sources.repos.map(({ repo }) => ({ id: repo.id, slug: repo.slug, main: repo.defaultBranch || "main" }));
	}

	/** The repository whose page is on screen (`/repos/<slug>…`), by its slug. */
	get #openRepo(): string | null {
		const at = page.url.pathname.match(/\/repos\/([^/?#]+)/);
		return this.#place() === "repos" && at ? decodeURIComponent(at[1]!) : null;
	}

	readonly repoRows = $derived.by<NavDoc[]>(() => {
		const base = this.#base();
		return this.#sources.repos.map(({ repo, branch }) => {
			const name = repo.fullName.split("/").pop() ?? repo.fullName;
			const href = `${base}/repos/${encodeURIComponent(repo.slug)}`;
			const at = branch || repo.defaultBranch || "main";
			const tab = (id: string) => `${href}?tab=${id}`;
			return {
				id: repo.id,
				title: name,
				href,
				icon: "repo" as const,
				kind: "repo" as const,
				menu: true,
				mono: true,
				current: this.#openRepo === repo.slug,
				branch: at,
				pinned: this.#pinnedKeys.has(`repo:${repo.id}`),
				ref: { kind: "repo" as const, id: repo.id, repoId: repo.id, label: name },
				card: {
					kind: "Repository",
					title: repo.fullName,
					facts: [{ label: "Branch", value: at }, ...this.#repoFacts(repo.id)],
					links: [{ label: "Overview", href }, { label: "Files", href: tab("files") }, { label: "Pull requests", href: tab("pulls") }, { label: "Branches", href: tab("branches") }, { label: "Issues", href: tab("issues") }],
				},
			};
		});
	});

	/** What the hover card of a repository says beyond its branch, once the repository page or the card has read it. */
	repoFacts = $state<(repoId: string) => { label: string; value: string }[]>(() => []);
	#repoFacts(repoId: string): { label: string; value: string }[] {
		return this.repoFacts(repoId);
	}

	/**
	 * The person's pins, read once for every place that shows or counts them (`resolvePins`): the live ones as rows, the
	 * archived or gone ones apart (the overview shows them to be unpinned), and those whose list is not read yet in neither.
	 */
	readonly resolvedPins = $derived.by<ResolvedPins<NavDoc>>(() => {
		const { docs, prototypes, research } = this.sections;
		const base = this.#base();
		const session = this.#session;
		const sheets = session.sheets;
		const projects = this.#projectEntries.map((entry) => entry.row);
		const sheetsRead = !!sheets?.loaded;
		const libraryRead = !!sheets?.libraryLoaded;
		const found = (row: NavDoc | undefined, read: boolean): PinTarget<NavDoc> => (row ? (row.archived ? { missing: "archived" } : { row }) : read ? { missing: "gone" } : "pending");
		return resolvePins<NavDoc>(this.#pinList, (pin) => {
			switch (pin.kind) {
				case "repo": {
					const row = this.repoRows.find((item) => item.id === pin.id);
					if (!row) return this.#sources.loaded ? { missing: "gone" } : "pending";
					const at = pin.ref ? `@${pin.ref.type}:${pin.ref.number ?? pin.ref.name}` : "";
					return { row: { ...row, id: `${row.id}${at}`, pinned: true, ref: refOfPin(pin), ...(pin.ref ? { note: { label: pin.ref.type === "pr" ? `#${pin.ref.number ?? pin.ref.name}` : pin.ref.name } } : {}) } };
				}
				case "doc":
				case "prototype": {
					const row = (pin.kind === "doc" ? docs : prototypes).find((item) => item.id === pin.id);
					const target = found(row && { ...row, pinned: true, children: undefined }, libraryRead);
					// A doc is wherever the library keeps it, whichever document the pin names (a board tab merged since).
					return typeof target === "object" && "row" in target && pin.sheetId !== undefined ? { ...target, sheetId: row!.sheetId ?? null } : target;
				}
				case "research": {
					const row = research.find((item) => item.id === pin.id);
					return found(row && { ...row, pinned: true, children: undefined }, sheetsRead);
				}
				case "project": {
					const row = projects.find((item) => item.id === pin.id);
					return found(row && { ...row, pinned: true, children: undefined }, !!session.containerState?.loaded);
				}
				case "file":
					return pin.path ? { row: { id: `file:${pin.path}`, title: pin.label || pin.path.split("/").pop() || pin.path, href: `${base}/files?path=${encodeURIComponent(pin.path)}`, icon: "file", kind: "file", mono: true, pinned: true, menu: true, ref: refOfPin(pin) } } : { missing: "gone" };
				case "block": {
					const home = blockHome(pin, sheetsRead ? !!sheets?.byId(pin.sheetId ?? null) : undefined, this.#workspaceHasBlock(pin.id));
					if (home === "pending" || "missing" in home) return home;
					const at = { ...pin, sheetId: home.sheetId };
					return { row: { id: `block:${pin.id}`, title: pin.label || "Block", href: tabHref(base, home.sheetId), icon: "square-dashed", kind: "block", pinned: true, menu: true, ref: refOfPin(at) }, sheetId: home.sheetId };
				}
				default:
					return { missing: "gone" };
			}
		});
	});

	/** Whether the workspace's own document has a block, as far as this tab has seen it; undefined when it has not. */
	#workspaceHasBlock(id: string): boolean | undefined {
		const blocks = this.#session.canvasBlocks;
		return blocks ? blocks.some((entry) => entry.block.id === id) : undefined;
	}

	/** The live pins as rows, in the order pinned. */
	readonly pinnedRows = $derived(this.resolvedPins.live.map((entry) => entry.row));
	/** Pins whose target is archived or gone. */
	readonly missingPins = $derived(this.resolvedPins.missing);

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

	// ── The three panes ─────────────────────────────────────────────────
	/** Projects: one list by state, and the earlier ones (made from old chats) behind a quiet line. */
	readonly projectLists = $derived.by(() => {
		const me = auth.user?.id ?? null;
		const entries = this.mine ? this.#projectEntries.filter((entry) => entry.container.createdBy?.id === me) : this.#projectEntries;
		const earlier = entries.filter((entry) => isEarlier(entry.container)).map((entry) => entry.row);
		const current = entries.filter((entry) => !isEarlier(entry.container));
		// One list in the order of the sidebar's sections: what needs you (and what else waits for you), then drafts (a
		// draft waits for someone to review its spec and start it, so it is not buried), then working, then ready.
		const items: NavDoc[] = [];
		for (const { group } of SIDEBAR_SECTIONS) {
			items.push(...current.filter((entry) => projectGroup(entry.container) === group).map((entry) => entry.row));
			if (group === "needs_you") items.push(...this.#waiting);
		}
		return { items, earlier };
	});

	/** Every row of a kind of Resources, before the filter. */
	readonly kinds = $derived.by(() => {
		const session = this.#session;
		const { docs, prototypes, research, canvases } = this.sections;
		const goalDocs = goalDocIds(session.goals?.ownDocs);
		const mark = (rows: NavDoc[], kind: string) => rows.map((row) => (this.#pinnedKeys.has(`${kind}:${row.id}`) ? { ...row, pinned: true } : row));
		return {
			docs: mark(docs.filter((doc) => !goalDocs.has(doc.id)), "doc"),
			prototypes: mark(prototypes, "prototype"),
			canvases,
			repos: this.repoRows,
			research: mark(research, "research"),
		} satisfies Record<NavItemId, NavDoc[]>;
	});

	/** Recent: what this person opened last in this workspace, every kind mixed; filled up from the newest of each kind. */
	readonly #recent = $derived.by<NavDoc[]>(() => {
		const kinds = this.kinds;
		const byKind: Record<string, NavDoc[]> = { doc: kinds.docs, prototype: kinds.prototypes, research: kinds.research };
		const rows: NavDoc[] = [];
		const seen = new Set<string>();
		const take = (row: NavDoc | undefined) => {
			if (row && !row.archived && !seen.has(row.id) && rows.length < RECENT_ROWS) (seen.add(row.id), rows.push(row));
		};
		for (const visit of listFor(preferences.value.recent ?? [], this.#session.workspace!.id)) take(byKind[visit.kind]?.find((row) => row.id === visit.id));
		const current = [...kinds.docs, ...kinds.prototypes, ...kinds.canvases, ...kinds.repos, ...kinds.research].find((row) => row.current);
		take(current);
		for (let at = 0; rows.length < 8 && at < 8; at++) for (const list of [kinds.docs, kinds.prototypes, kinds.canvases, kinds.repos]) take(list[at]);
		return rows;
	});

	/** The folders of Resources in the person's order, without the hidden ones (and Research while it holds nothing). */
	readonly folders = $derived.by<NavItemId[]>(() =>
		this.tree
			.sorted((Object.keys(FOLDER_LABEL) as NavItemId[]).map((id) => ({ id })))
			.map(({ id }) => id)
			.filter((id) => !this.tree.isHidden(id) && (id !== "research" || this.kinds.research.length > 0)),
	);

	/** The "+" of a folder: what it makes. Repos also has a ⋯ menu: connect one, or manage them in Settings. */
	#folderAdd(id: NavItemId): Pick<NavKindSection, "onadd" | "addLabel" | "menu"> {
		const session = this.#session;
		if (id === "docs" && session.canEdit && session.sheets?.loaded) return { onadd: () => void this.newDoc(), addLabel: "New doc" };
		if (id === "canvases" && session.canEdit && session.sheets) return { onadd: () => void this.newCanvas(), addLabel: "New sheet" };
		if (id === "prototypes" && session.canEdit && session.work) return { onadd: () => session.work?.start({ mode: "prototype" }), addLabel: "New prototype" };
		if (id === "repos") {
			const manage = { id: "manage", label: "Manage repositories", icon: "gear" as const, hint: "Settings", divider: session.canEdit, onselect: () => void openSettings("repositories") };
			if (!session.canEdit) return { menu: [manage] };
			return { onadd: () => void openConnectRepos(), addLabel: "Connect a repository", menu: [{ id: "connect", label: "Connect a repository…", icon: "plus", onselect: () => void openConnectRepos() }, manage] };
		}
		return {};
	}

	/** Docs' "+": the doc is made and opened, its folder unfolded, and its row waits for a name. */
	async newDoc(): Promise<void> {
		const made = await newDoc(this.#session, this.#base());
		if (!made) return;
		if (this.tree.folded("docs")) this.tree.fold("docs", false);
		this.renaming = made;
	}

	/**
	 * "Merge queue 3" over the projects while the queue holds any (its failed ones too, which it does not count): it
	 * opens the queue on the Projects page. Paused, it says so in the warn tone.
	 */
	#queueLink(base: string): NonNullable<NavPane["lead"]> {
		const queue = queueEntries(this.#session.containers);
		if (!queue.length) return [];
		const active = queue.filter((entry) => !entry.failed);
		const paused = active.some((entry) => entry.paused);
		const label = paused ? "Merge queue paused" : "Merge queue";
		return [{ id: "merge-queue", label, href: `${base}/projects?queue`, icon: "pull-request", count: active.length, ...(paused ? { tone: "warn" as const } : {}), ariaLabel: `${label}, ${plural(active.length, "project")}` }];
	}

	/** The Actions row is unfolded to list the actions: null until the person folds or unfolds it (then: open on its pages). */
	actionsOpen = $state<boolean | null>(null);

	/** Folds or unfolds the Actions row; remembered in this browser, per workspace. */
	toggleActions(open: boolean): void {
		this.actionsOpen = open;
		try {
			localStorage.setItem(`${ACTIONS_OPEN_KEY}:${this.#session.workspace!.id}`, open ? "1" : "0");
		} catch {
			// Storage is off: it is kept for this page only.
		}
	}

	/** "Actions" under Overview, with how many there are; unfolded, each action is a row under it that goes to its page. */
	readonly #actionsRow = $derived.by<NavDoc>(() => {
		const base = this.#base();
		const place = this.#place();
		const store = actionsOf(this.#session.workspace!.id);
		const list = store.actions.filter((action) => !action.archivedAt);
		const path = page.url.pathname;
		const openSlug = place === "actions" && path.startsWith(`${base}/actions/`) ? decodeURIComponent(path.slice(base.length + 9).split("/")[0] ?? "") : null;
		const open = (this.actionsOpen ?? place === "actions") && list.length > 0;
		const href = `${base}/actions`;
		return {
			id: "actions",
			title: "Actions",
			href,
			icon: "zap",
			kind: "view",
			current: place === "actions" && !(open && openSlug),
			...(list.length ? { count: list.length, unfolds: open ? ("open" as const) : ("folded" as const) } : {}),
			// The row goes to the page; on the page it folds and unfolds the list instead.
			onselect: () => {
				if (place === "actions" && !openSlug) return this.toggleActions(!open);
				if (!open) this.toggleActions(true);
				void goto(href);
			},
			...(open
				? {
						children: list.map((action) => ({
							id: `action:${action.id}`,
							title: action.title,
							href: `${base}/actions/${encodeURIComponent(action.slug)}`,
							icon: actionIcon(action),
							// Dragged into a chat's composer, it gives that chat's agent the action as a tool.
							kind: "action" as const,
							ref: { kind: "action" as const, id: action.id, label: action.title },
							depth: 1,
							current: openSlug === action.slug,
							...(action.draft ? { note: { label: "Draft", tone: "info" as const } } : {}),
							...(action.lastRun?.status === "waiting" ? { dot: "warn" as const } : action.lastRun?.status === "running" ? { running: true } : {}),
						})),
					}
				: {}),
		};
	});

	readonly panes = $derived.by<NavPane[]>(() => {
		const tree = this.tree;
		const base = this.#base();
		const place = this.#place();
		const pins = this.pinnedRows.length;
		const workspace: NavPane = {
			id: "workspace",
			label: "Workspace",
			folded: tree.paneFolded("workspace"),
			sections: [{ id: "workspace", label: "Workspace", headless: true, items: [{ id: "overview", title: "Overview", href: base, icon: "home", kind: "view", current: place === "home", ...(pins ? { mark: { icon: "pin" as const, label: `${plural(pins, "pinned item")}` }, count: pins } : {}) }, this.#actionsRow] }],
		};
		const { items, earlier } = this.projectLists;
		const quiet = earlier.length ? `${earlier.length} earlier` : "";
		const projects: NavPane = {
			id: "projects",
			label: "Projects",
			folded: tree.paneFolded("projects"),
			size: tree.panes.sizes.projects,
			sections: [{ id: "projects", label: "Projects", headless: true, items, empty: this.mine ? "None of your projects is open" : "No open projects" }],
			...(quiet ? { quiet: { label: quiet, open: tree.panes.quietOpen, ontoggle: () => tree.toggleQuiet(), sections: [{ id: "earlier" as const, label: "Earlier", headless: true, items: earlier }] } } : {}),
			lead: this.#queueLink(base),
			links: [{ id: "closed", label: "Closed projects", href: `${base}/projects?closed=1` }],
		};
		const kinds = this.kinds;
		const needle = this.query.trim().toLowerCase();
		// Folders, file-tree style: Recent first, then each kind in the person's order. A filter looks in every kind
		// folder at once and shows the ones with a match unfolded.
		const folder = (id: NavItemId): NavKindSection => ({
			id,
			label: FOLDER_LABEL[id],
			folder: true,
			items: kinds[id],
			total: kinds[id].filter((row) => !row.archived).length,
			folded: tree.folded(id),
			limit: FOLDER_ROWS,
			empty: FOLDER_EMPTY[id],
			...this.#folderAdd(id),
			...(id === "prototypes" && kinds.prototypes.length > 0 ? { more: { label: "All prototypes", href: `${base}/prototypes` } } : {}),
		});
		const sections: NavKindSection[] = needle
			? this.folders
					.map((id) => ({ id, items: kinds[id].filter((item) => item.title.toLowerCase().includes(needle)) }))
					.filter(({ items }) => items.length > 0)
					.map(({ id, items }) => ({ id, label: FOLDER_LABEL[id], folder: true, items, folded: false }))
			: [{ id: "recent", label: "Recent", folder: true, icon: "history", items: this.#recent, total: 0, folded: tree.folded("recent"), empty: "Nothing opened yet" }, ...this.folders.map(folder)];
		const resources: NavPane = {
			id: "resources",
			label: "Resources",
			folded: tree.paneFolded("resources"),
			size: tree.panes.sizes.resources,
			filter: { placeholder: "Filter resources", value: this.query, open: this.filtering || !!this.query, oninput: (value) => ((this.filtering = true), (this.query = value)) },
			sections,
			...(needle ? { empty: "Nothing matches" } : {}),
			outline: true,
		};
		const once = (rows: NavDoc[]) => rows.filter((row, at) => rows.findIndex((other) => other.id === row.id) === at);
		const marked = (section: NavKindSection): NavKindSection => ({ ...section, items: once(section.items).map((item) => (section.id === this.rowsSection && this.rows.has(item.id) ? { ...item, selected: true } : item)) });
		return [workspace, projects, resources].map((pane) => ({ ...pane, sections: pane.sections.map(marked), ...(pane.quiet ? { quiet: { ...pane.quiet, sections: pane.quiet.sections.map(marked) } } : {}) }));
	});

	foldPane(id: PaneId): void {
		this.tree.foldPane(id);
	}

	/** The New resource menu of Resources' "+". */
	readonly newResource = $derived.by(() => {
		const session = this.#session;
		const base = this.#base();
		const canStart = session.canEdit && !!session.work;
		const canvasMade = session.canEdit && !!session.sheets;
		return [
			...(session.canEdit && session.sheets?.loaded ? [{ id: "doc", label: "New doc", icon: "file-text" as const, onselect: () => void newDoc(session, base) }] : []),
			...(canvasMade ? [{ id: "canvas", label: "New sheet", icon: "grid" as const, onselect: () => void this.newCanvas() }] : []),
			...(canStart ? [{ id: "prototype", label: "New prototype", icon: "square-dashed" as const, onselect: () => session.work?.start({ mode: "prototype" }) }] : []),
			...(canStart ? [{ id: "goal", label: "Set a goal", icon: "target" as const, onselect: () => session.work?.start({ mode: "goal" }) }] : []),
		];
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

	readonly rowsOrder = $derived(this.panes.flatMap((pane) => [...pane.sections, ...(pane.quiet?.sections ?? [])]).find((section) => section.id === this.rowsSection)?.items ?? []);
	readonly rowsPicked = $derived(this.rows.ordered(this.rowsOrder.map((item) => item.id)).map((id) => this.rowsOrder.find((item) => item.id === id)!).filter(Boolean));
	readonly selecting = $derived(!this.picking ? null : this.picked.length ? ("projects" as const) : this.rowsPicked.length ? this.rowsSection : null);

	/**
	 * The selection's menu for a row's right-click or ⋯, when the row is one of two or more selected: the selection
	 * bar's actions, and what they do. Null keeps the row's own menu (outside the selection, one selected, a viewer).
	 */
	selectionMenu(item: NavDoc, section: NavKindSection["id"] | null | undefined): SelectionMenuModel | null {
		if (!section || section === "projects" || item.kind === "project") {
			const picked = this.picked;
			const actions = this.#session.canEdit ? bulkActions(picked) : [];
			if (!actsOnSelection(item.id, { ids: picked.map((container) => container.id), actionable: actions.length > 0 })) return null;
			const n = picked.length;
			return {
				count: n,
				text: `${n} projects selected`,
				label: `Actions for ${n} selected projects`,
				actions,
				running: this.bulk.running ?? (this.#session.containerState?.busy?.startsWith("queue:") ? "queue" : null),
				onaction: (id) => this.bulk.ask(id, picked),
				onclear: () => this.selection.clear(),
			};
		}
		const rowsSection = this.rowsSection;
		if (section !== rowsSection || !rowsSection) return null;
		const rows = this.rowsPicked;
		const actions = this.rowsBulk.actions(rowsSection, rows);
		if (!actsOnSelection(item.id, { ids: rows.map((row) => row.id), actionable: actions.length > 0 })) return null;
		const said = counting(rowsSection, rows.length);
		return {
			count: rows.length,
			text: `${said} selected`,
			label: `Actions for ${said} selected`,
			actions,
			running: this.rowsBulk.running,
			onaction: (id) => this.rowsBulk.ask(id, rowsSection, rows),
			onclear: () => this.rows.clear(),
		};
	}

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
		const lists = { docs, prototypes, research, canvases, repos: this.repoRows } as const;
		let found: [NavKindSection["id"], string] | null = null;
		for (const kind of ["docs", "prototypes", "research", "canvases", "repos"] as const) {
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

/** The workspace's sidebar state, for the pages under the layout that show what it lists (the overview). */
const SIDEBAR = Symbol("yard.sidebar-state");
export const provideSidebar = (get: () => SidebarState | null): void => void setContext(SIDEBAR, get);
export const useSidebar = (): (() => SidebarState | null) => getContext<(() => SidebarState | null) | undefined>(SIDEBAR) ?? (() => null);

/** What `BulkMenu` is drawn with for a row of a selection (`Sidebar.selectionMenu`). */
export interface SelectionMenuModel {
	count: number;
	text: string;
	label: string;
	actions: SelectionAction[];
	running: string | null;
	onaction: (id: string) => void;
	onclear: () => void;
}
