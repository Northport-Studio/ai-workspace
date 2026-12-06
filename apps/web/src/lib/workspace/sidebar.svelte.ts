/**
 * What the workspace's one sidebar lists under its places: Active (the open projects with their state in a word), Pinned
 * and Runs, kept live from the session, with every doc, prototype, sheet, repository and pin the rows and Home read.
 * Pinned's fold is remembered per workspace in this browser. The sidebar component draws them.
 */
import { getContext, setContext, untrack } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { acceptedBy, dropTargetOf, itemOfWorkRef, refFieldsOfItem, workRefOfItem, type NavDoc, type NavKindSection, type NavSectionLink, type NavSelectHow, type WorkRef } from "@yard/shared/ui";
import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { sharedDocsOf } from "#lib/library/doc-share.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { blockHome, pinKey, refOfPin, resolvePins, type PinTarget, type ResolvedPins } from "#lib/state/pins.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { registerNavDropTargets } from "./drop-targets.ts";

import { investigationHref, investigationOf } from "./investigations.ts";
import { dropRefusal, type AttachTarget } from "./nav-attach.ts";
import { placeInOrder, sortByOrder } from "./row-order.ts";
import { counting, NavBulk, type BulkSection } from "./nav-bulk.svelte.ts";
import { dragSet } from "./drag-set.ts";
import { prototypeProjects } from "#lib/prototypes/projects.ts";
import { NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
import { FOLDER_LABEL, HIDEABLE, NavTree, type NavItemId } from "./nav-tree.svelte.ts";
import { queueEntries } from "#lib/container/merge-queue.ts";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { newDoc } from "./new-doc.ts";
import { agentOf, cutActive, needsYouRows } from "./place-lists.ts";
import { projectNeed, type AskingItem } from "./home-lists.ts";
import { tabHref, type WorkspacePlace } from "./places.ts";
import { bulkActions, ProjectBulk } from "./project-bulk.svelte.ts";
import { nextStep, projectGroup, projectStatus, SIDEBAR_SECTIONS } from "./project-groups.ts";
import { descendants, holds, projectTree, urgentRank, type ProjectNode } from "./project-tree.ts";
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

/** A project's row while this browser merges it from its Done bar (`ContainersState.mergingOf`). */
export const MERGING_STATUS = {
	merging: { label: "Merging", tone: "info", spin: true, title: "Merging pull requests" },
	finishing: { label: "Finishing", tone: "info", spin: true, title: "Merged, closing the project" },
} as const satisfies Record<string, NonNullable<NavDoc["status"]>>;

/** A project of Active's tree, with its row. */
type ActiveNode = ProjectNode<{ id: string; entry: { container: ContainerDto; row: NavDoc } }>;
/** Where a project's own state puts it among Active's groups (lower is more urgent). */
const activeRank = (item: { entry: { container: ContainerDto } }): number => SIDEBAR_SECTIONS.findIndex(({ group }) => group === projectGroup(item.entry.container));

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

/** The second line of a project's row: where it works, and where it stands (`merging`: what this browser's merge of it is at). */
export function projectLine(container: ContainerDto, merging: "merging" | "finishing" | null = null): string {
	const repos = container.repos.filter((repo) => !repo.worktreeRemoved);
	const where = repos.length > 1 ? `${repos.length} repos` : repos[0] ? (repos[0].fullName.split("/").pop() ?? repos[0].fullName) : "";
	const group = projectGroup(container);
	const state = merging ?? (group === "needs_you" ? nextStep(container) : group === "running" ? `${agentOf(container)} working` : projectStatus(container).label.toLowerCase());
	return [where, state].filter(Boolean).join(", ");
}

/** Whether a project was made from an old chat and has had no message since. Until then it folds under Earlier. */
const isEarlier = (container: ContainerDto): boolean => !!(container as ContainerDto & { convertedAt?: string | null }).convertedAt;

/** A project's state in one short word, at the right of its row in Active: asks, failed, working, ready, draft, stopped. */
const specWaits = (container: ContainerDto): boolean => projectNeed(container)?.label === "Spec waits for review";

export function stateWord(container: ContainerDto): string {
	const group = projectGroup(container);
	const { kind } = projectStatus(container);
	if (group === "needs_you") return kind === "setup_failed" || kind === "error" ? "failed" : "asks";
	if (group === "running") return "working";
	if (group === "review") return "ready";
	// A draft whose spec waits for review waits on you, as Home's Needs you says.
	if (specWaits(container)) return "review";
	return kind === "stopped" ? "stopped" : "draft";
}

export class SidebarState {
	#session: WorkspaceSession;
	#base: () => string;
	#place: () => WorkspacePlace;

	readonly tree: NavTree;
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
	/** The workspace's projects, as a picker lists them. */
	get projects(): { id: string; title: string }[] {
		return this.#session.containers.map((container) => ({ id: container.id, title: container.title }));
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
			const merging = session.containerState?.mergingOf(container.id) ?? null;
			const row: NavDoc = {
				...base,
				detail: projectLine(container, merging),
				note: undefined,
				running: false,
				// A finished project can be waiting for an answer too: its badge elsewhere says Done, its row here says so.
				// A failed one carries why ("Setup failed: …") as its tooltip and accessible name.
				status: merging ? MERGING_STATUS[merging] : container.agentState === "awaiting_input" ? NEEDS_INPUT : specWaits(container) ? { label: "Spec waits for review", tone: "warn" } : { label: status.label, tone: status.tone, spin: projectGroup(container) === "running", ...(container.agentState === "error" && container.error ? { title: container.error } : {}) },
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


	/** Docs, prototypes, research and sheets whose chat asks the person something: Active and Home's Needs you list them. */
	readonly #asked = $derived.by(() => {
		const { docs, prototypes, research, canvases } = this.sections;
		const asked = (rows: NavDoc[], kind: AskingItem["kind"], word: string) => rows.filter((row) => row.note === NEEDS_INPUT && !row.archived).map((row) => ({ row, kind, word }));
		return [...asked(prototypes, "prototype", "Prototype"), ...asked(docs, "doc", "Doc"), ...asked(research, "research", "Research"), ...asked(canvases, "canvas", "Sheet")];
	});
	readonly asking = $derived<AskingItem[]>(this.#asked.map(({ row, kind }) => ({ kind, id: row.id, title: row.title, href: row.href })));

	/** What waits for you beyond the projects: things whose chat asks something, conflicts. */
	readonly #waiting = $derived.by<NavDoc[]>(() => {
		const session = this.#session;
		const rows = needsYouRows(this.#asked.map(({ row, word }) => ({ row, kind: word, why: "waits for an answer" })));
		const conflicts = session.conflicts?.count ?? 0;
		if (conflicts > 0) rows.push({ id: "conflicts", title: `${conflicts} conflict${conflicts === 1 ? "" : "s"}`, href: session.conflictsHref(), icon: "alert", kind: "view", detail: "Two changes to one file", dot: "danger" });
		return rows;
	});

	/** How many things wait for the person: the mark on a phone's ☰. */
	readonly needsYou = $derived(this.#projectEntries.filter((entry) => projectGroup(entry.container) === "needs_you").length + this.#waiting.length);

	// ── The list ────────────────────────────────────────────────────────
	/** Every resource of a kind (the Files place counts them; Home reads them). */
	readonly kinds = $derived.by(() => {
		const { docs, prototypes, research, canvases } = this.sections;
		const mark = (rows: NavDoc[], kind: string) => rows.map((row) => (this.#pinnedKeys.has(`${kind}:${row.id}`) ? { ...row, pinned: true } : row));
		return {
			docs: mark(docs, "doc"),
			prototypes: mark(prototypes, "prototype"),
			canvases,
			repos: this.repoRows,
			research: mark(research, "research"),
		} satisfies Record<NavItemId, NavDoc[]>;
	});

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
	#queueLink(base: string): NavSectionLink[] {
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

	/** "Actions" under Runs, with how many there are; unfolded, each action is a row under it that goes to its page. */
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

	/** "Foundation, from Build my own Discord, atlas, started 2h ago": what tells a project from another of its name. */
	#whichProject(container: ContainerDto): string {
		const from = container.sourceSheetId ? this.#session.sheets?.byId(container.sourceSheetId)?.name : undefined;
		const repos = container.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => repo.fullName.split("/").pop() ?? repo.fullName);
		const started = relativeTime(container.createdAt);
		return [container.title || container.slug, from && `from ${from}`, repos.join(", "), started && `started ${started}`].filter(Boolean).join(", ");
	}

	/** Apps of the workspace that run: Runs' Apps row counts them (the layout follows them). */
	appsRunning = $state(0);

	/**
	 * The sidebar under its places: Active (the open projects, by what they wait for, the one on screen always among
	 * them; its heading links to Projects and says how many are working), Pinned (folded to its count until unfolded),
	 * Resources (a folder per kind: Docs, and Prototypes, Sheets, Repos once shown, Research when there is any, each
	 * folding, with its "+", its rows draggable) and Runs (Monitors, and Actions once there is one). Every heading folds.
	 */
	readonly list = $derived.by<NavKindSection[]>(() => {
		const base = this.#base();
		const place = this.#place();
		const session = this.#session;
		const pins = this.pinnedRows;
		const open = this.#projectEntries;
		const ordered = this.#activeTree;
		const current = open.find((entry) => entry.row.current)?.container.id ?? null;
		// Two open projects can share a name: their tooltips say which is which.
		const { shown, toggle } = cutActive(ordered, this.tree.activeAll, (node) => holds(node, current));
		const names = new Map<string, number>();
		for (const node of shown) names.set(node.item.entry.row.title, (names.get(node.item.entry.row.title) ?? 0) + 1);
		// The project on screen is always shown: its parents unfold to it.
		const isOpen = (node: ActiveNode) => this.tree.projectOpen(node.item.id) || node.children.some((child) => holds(child, current));
		const rowOf = (node: ActiveNode, depth: number): NavDoc => {
			const { entry } = node.item;
			const below = descendants(node).map((one) => one.entry.container);
			const unfolded = isOpen(node);
			// A parent says what its most urgent sub-project needs, when that is more than its own state.
			const word = below.some((one) => projectGroup(one) === "needs_you") && projectGroup(entry.container) !== "needs_you" ? "asks" : stateWord(entry.container);
			return {
				...entry.row,
				detail: undefined,
				note: { label: word },
				...(depth ? { depth } : {}),
				...((names.get(entry.row.title) ?? 0) > 1 ? { tip: this.#whichProject(entry.container) } : {}),
				...(node.children.length
					? {
							count: below.length,
							unfolds: unfolded ? ("open" as const) : ("folded" as const),
							foldsWhat: "sub-projects",
							onfold: () => this.tree.foldProject(node.item.id, !unfolded),
							...(unfolded ? { children: node.children.map((child) => rowOf(child, depth + 1)) } : {}),
						}
					: {}),
			};
		};
		const listed: NavDoc[] = shown.map((node) => rowOf(node, 0));
		// What else waits for you (a doc or prototype whose chat asks, conflicts) goes right after the projects
		// that ask, each with its word, so everything the ☰ badge counts is listed; the tooltip says what it is.
		const asks = shown.filter((node) => urgentRank(node, activeRank) === 0).length;
		const waiting = this.#waiting.map((row): NavDoc => ({ ...row, detail: undefined, dot: undefined, tip: `${row.title}: ${row.detail ?? ""}`, ...(row.id === "conflicts" ? { status: { label: "Conflict", tone: "danger" as const } } : { status: NEEDS_INPUT, note: { label: "asks" } }) }));
		listed.splice(asks, 0, ...waiting);
		const monitors = session.monitorsNav;
		// How many projects an agent works on: the heading says it, its hover card lists them.
		const working = open.filter((entry) => !isEarlier(entry.container) && projectGroup(entry.container) === "running");
		const workingAside: NavKindSection["aside"] = working.length
			? {
					label: `${working.length} working`,
					tone: "info",
					spin: true,
					card: {
						kind: "Projects",
						title: `${working.length} ${working.length === 1 ? "project" : "projects"} working`,
						facts: working.slice(0, 10).map((entry) => ({ label: entry.row.title, value: stateWord(entry.container), tone: "info" as const })),
						...(working.length > 10 ? { text: `And ${working.length - 10} more` } : {}),
					},
				}
			: undefined;
		const actions = this.#actionsRow;
		const sections: NavKindSection[] = [
			{
				id: "active",
				label: "Projects",
				href: `${base}/projects`,
				folded: this.tree.folded("active"),
				total: open.filter((entry) => !isEarlier(entry.container)).length,
				...(workingAside ? { aside: workingAside } : {}),
				items: listed,
				empty: "No open projects",
				links: this.#queueLink(base),
				...(toggle ? { more: { ...toggle, onselect: () => this.tree.showAllActive() } } : {}),
			},
			{ id: "pinned", label: "Pinned", items: pins, total: pins.length, folded: this.tree.pinsFolded, pins: true, empty: "Drag things here to pin them", more: { label: "All pinned", href: `${base}/pinned` } },
			...this.#folders(),
			{
				id: "runs",
				label: "Runs",
				folded: this.tree.folded("runs"),
				// Monitors, with every monitor's state in its hover card; Actions only once there is one (Apps is under More).
				items: [
					{ id: "monitors", title: "Monitors", href: `${base}/monitors`, icon: "activity", kind: "monitor", current: place === "monitors", ...(monitors?.note ? { note: monitors.note } : monitors?.count ? { count: monitors.count } : {}), ...(monitors?.card ? { card: monitors.card } : {}) },
					...(actions.count || actions.current || place === "actions" ? [actions] : []),
				],
			},
		];
		const once = (rows: NavDoc[]) => rows.filter((row, at) => rows.findIndex((other) => other.id === row.id) === at);
		return sections.map((section) => ({ ...section, items: once(section.items).map((item) => (section.id === this.rowsSection && this.rows.has(item.id) ? { ...item, selected: true } : item)) }));
	});

	/**
	 * Active's open projects as a tree: sub-projects fold under their parent, the top level lists each parent in the group
	 * of whatever under it is most urgent (a sub-project that asks puts its parent under Needs you), and every level keeps
	 * the order the person dragged its rows into.
	 */
	readonly #activeTree = $derived.by(() => {
		const open = sortByOrder(
			this.#projectEntries.filter((entry) => !isEarlier(entry.container)),
			(entry) => entry.container.id,
			this.tree.projectOrder,
		);
		const tree = projectTree(open.map((entry) => ({ id: entry.container.id, parentId: entry.container.parentId, entry })));
		return SIDEBAR_SECTIONS.flatMap((_, at) => tree.filter((node) => urgentRank(node, activeRank) === at));
	});

	/** Every row of Active's tree, top to bottom, with the rows it can be moved among: its siblings, in the same group at the top. */
	readonly #activeLines = $derived.by(() => {
		const lines: { id: string; among: string }[] = [];
		const walk = (nodes: ActiveNode[], among: (node: ActiveNode) => string) => {
			for (const node of nodes) {
				lines.push({ id: node.item.id, among: among(node) });
				walk(node.children, () => `under:${node.item.id}`);
			}
		};
		walk(this.#activeTree, (node) => `top:${urgentRank(node, activeRank)}`);
		return lines;
	});

	/** The folders of Resources in the person's order, without the hidden ones (and Research while it holds nothing). */
	readonly folders = $derived.by<NavItemId[]>(() =>
		this.tree
			.sorted(HIDEABLE.map((id) => ({ id })))
			.map(({ id }) => id)
			.filter((id) => !this.tree.isHidden(id) && (id !== "research" || this.kinds.research.length > 0)),
	);

	/**
	 * Every folder `@` and Attach offer, the shown ones first: a folder hidden from the sidebar (Prototypes, Sheets and
	 * Repositories start hidden) still holds things a chat or a project can be given.
	 */
	readonly mentionFolders = $derived.by<NavItemId[]>(() => [...this.folders, ...this.tree.sorted(HIDEABLE.map((id) => ({ id }))).map(({ id }) => id).filter((id) => !this.folders.includes(id))]);

	/** Resources: a folder per kind, in the person's order, under one quiet heading; Research only once there is any. */
	#folders(): NavKindSection[] {
		const kinds = this.kinds;
		return this.folders.map((id, at): NavKindSection => {
			// Every row, so none comes and goes as pages change; the folder folds, and the list scrolls. Archived rows are
			// listed apart, behind the folder's "Archived N".
			const rows = kinds[id];
			const live = rows.filter((row) => !row.archived).length;
			const add = this.#folderAdd(id);
			const menu = this.#folderMenu(id);
			return {
				id,
				label: FOLDER_LABEL[id],
				folder: true,
				...(at === 0 ? { group: "Resources" } : {}),
				// One step in, under the folder's heading, so a row never reads as another folder.
				items: rows.map((row) => ({ ...row, depth: (row.depth ?? 0) + 1 })),
				total: live,
				folded: this.tree.folded(id),
				empty: FOLDER_EMPTY[id],
				...(add ? { add } : {}),
				...(menu ? { menu } : {}),
				...(id === "prototypes" && live > 0 ? { more: { label: "All prototypes", href: `${this.#base()}/prototypes` } } : {}),
			};
		});
	}

	/** A folder's "+": what it makes. */
	#folderAdd(id: NavItemId): NavKindSection["add"] {
		const session = this.#session;
		if (id === "docs" && session.canEdit && session.sheets?.loaded) return { label: "New doc", onselect: () => void this.newDoc() };
		if (id === "canvases" && session.canEdit && session.sheets) return { label: "New sheet", onselect: () => void this.newCanvas() };
		if (id === "prototypes" && session.canEdit && session.work) return { label: "New prototype", onselect: () => session.work?.start({ mode: "prototype" }) };
		if (id === "repos" && session.canEdit) return { label: "Connect a repository", onselect: () => void openConnectRepos() };
		return undefined;
	}

	/** A folder's ⋯: Repos' connect one, or manage them in Settings (a viewer has only the latter). */
	#folderMenu(id: NavItemId): NavKindSection["menu"] {
		if (id !== "repos") return undefined;
		const session = this.#session;
		const manage = { id: "manage", label: "Manage repositories", icon: "gear" as const, hint: "Settings", divider: session.canEdit, onselect: () => void openSettings("repositories") };
		return session.canEdit ? [{ id: "connect", label: "Connect a repository…", icon: "plus", onselect: () => void openConnectRepos() }, manage] : [manage];
	}

	/** How many resources the workspace holds (docs, prototypes, sheets, repositories, research): the Files place counts them. */
	readonly fileCount = $derived(Object.values(this.kinds).reduce((all, rows) => all + rows.filter((row) => !row.archived).length, 0));

	/** Folds Pinned, or unfolds it. */
	fold(id: NavKindSection["id"]): void {
		if (id === "pinned") this.tree.foldPins();
		else this.tree.fold(id);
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

	readonly rowsOrder = $derived(this.list.find((section) => section.id === this.rowsSection)?.items ?? []);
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

	draggable = (item: NavDoc): boolean => (!!item.menu || !!item.ref) && !UNDRAGGABLE.has(item.kind ?? "doc");
	/** What a drag of a row carries: with two or more selected in its section, every selected row of its kind. */
	dragSet(item: NavDoc, section: NavKindSection["id"] | null): NavDoc[] {
		const projects = !section || section === "projects" || item.kind === "project";
		const selected = projects ? this.picked.map((container) => this.#projectEntries.find((entry) => entry.container.id === container.id)?.row).filter((row): row is NavDoc => !!row) : section === this.rowsSection ? this.rowsPicked : [];
		return dragSet(item, selected, this.draggable);
	}

	/** Whether `target` takes a drop; with the row being `dragged` in the sidebar, whether it takes that one. */
	attachable = (target: NavDoc, dragged?: NavDoc | null): boolean => {
		if (NO_DROP.has(target.kind ?? "doc") || !dropTargetOf(target.kind ?? "doc")) return false;
		return !dragged || !dropRefusal({ kind: (target.kind ?? "doc") as WorkRef["kind"], id: target.id }, dragged.ref ?? ({ kind: dragged.kind ?? "doc", id: dragged.id } as WorkRef));
	};

	/** Whether `dragged` can be put before or after `target` in `section`: Active's projects, among siblings of one group. */
	movable = (section: NavKindSection["id"], dragged: NavDoc, target: NavDoc): boolean => {
		if (section !== "active" || dragged.kind !== "project" || target.kind !== "project" || dragged.id === target.id) return false;
		const of = (id: string) => this.#activeLines.find((line) => line.id === id)?.among;
		const from = of(dragged.id);
		return !!from && from === of(target.id);
	};

	/** Puts `dragged` before (or `after`) `target` in Active, and remembers that order in this browser. */
	move(section: NavKindSection["id"], dragged: NavDoc, target: NavDoc, after: boolean): void {
		if (!this.movable(section, dragged, target)) return;
		const next = placeInOrder(this.#activeLines.map((line) => line.id), this.tree.projectOrder, dragged.id, target.id, after);
		if (next) this.tree.setProjectOrder(next);
	}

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
