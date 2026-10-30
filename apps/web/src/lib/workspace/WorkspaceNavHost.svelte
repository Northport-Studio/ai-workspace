<script lang="ts">
	/*
	 * The sidebar of a workspace: a rail of places (Home, Work, Library, Chats, Files, Live, Feedback; Repositories,
	 * People, Settings and the runner's state at its foot) and one list beside it with the rows of the place on screen:
	 * Home what needs you, the pins and what was opened lately; Work the open projects by what they wait for; the Library
	 * goals, docs, prototypes, canvases and research, a few of each with a filter; on a canvas its blocks ("On this
	 * tab"); Live the monitors, apps and insights; Chats, Files and Feedback a short list each. Every row keeps its ⋯ menu,
	 * selection, drag into the composer and drop targets. The list can be hidden, leaving the rail; a narrow window and a
	 * phone have both in a drawer.
	 */

	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { acceptedBy, dropTargetOf, itemOfWorkRef, ListRow, refFieldsOfItem, workRefOfItem, type WorkRef, NavItemMenu, SidebarCustomizeDialog, WorkspaceNav, type IconName, type SidebarCustomizeItem, type ListItem, type NavDoc, type NavKindSection, type NavList, type RailBadge, type RailFootItem, type RailPlace, type WorkMode, type NavItemMenuArgs, type NavSelectHow, type StatusTone } from "@yard/shared/ui";
	import { appsApi } from "#lib/apps/client.ts";
	import type { WorkspaceApps } from "@yard/shared/contract";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { listFor } from "./recent.ts";
	import { HIDEABLE_PLACES, RAIL_PLACES, railHref, railPlaceOf, type RailPlaceId } from "./rail.ts";
	import { cutSection, LIBRARY_ROWS, monitorRows, needsYouRows, workSections } from "./place-lists.ts";
	import { libraryDocsProps } from "#lib/library/nav-props.svelte.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { outlineItems } from "#lib/canvas/list-rows.ts";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { pinKey, refOfPin } from "#lib/state/pins.ts";
	import { newDoc } from "./new-doc.ts";
	import { goalDocIds } from "./goal-docs.ts";
	import { registerNavDropTargets } from "./drop-targets.ts";
	import type { AttachTarget } from "./nav-attach.ts";
	import { investigationHref, investigationOf } from "./investigations.ts";
	import { goalRow, NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
	import { Selection } from "./selection.svelte.ts";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions, ProjectBulk } from "./project-bulk.svelte.ts";
	import { NavBulk, type BulkSection } from "./nav-bulk.svelte.ts";
	import { ConfirmDialog, SelectionBar } from "@yard/shared/ui";
	import type { NavItemId, NavTree } from "./nav-tree.svelte.ts";
	import { nextStep, projectGroup, type ProjectGroup } from "./project-groups.ts";
	import { tabHref, type WorkspacePlace } from "./places.ts";
	import { prototypeProjects } from "#lib/prototypes/projects.ts";
	import { recordVisit } from "./recent.svelte.ts";
	import { relativeTime } from "./time.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { sharedDocsOf } from "#lib/library/doc-share.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** Open (the tree), or collapsed to the rail. */
		open: boolean;
		/** `beside` the page, or a narrow window's and a phone's `drawer`. */
		variant: "beside" | "drawer";
		/** The workspace's address, `/<org>/w/<workspace>`. */
		base: string;
		/** The place on screen. */
		place: WorkspacePlace;
		ontoggle: (open: boolean) => void;
		/** Beside the page: how wide it is drawn, and what dragging its right edge does. */
		width?: number;
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
		/** What is folded and unfolded. The layout owns it, so the drawer shows the same tree. */
		tree: NavTree;
		/** What the Monitors row says at its right: "1 failing", else "2 waiting". */
		monitors?: { count?: number; note?: { label: string; tone?: StatusTone } } | null;
		/** Running apps, on the Apps row. */
		apps?: number;
		/** People with access, on the People row. */
		people?: number;
		/** "People" at the foot: the share dialog. */
		onpeople: () => void;
		/** Shown at the top of a drawer: the organization and the workspace. */
		header?: Snippet;
	}

	let { session, open, variant, base, place, ontoggle, width, resize, tree, monitors = null, apps, people, onpeople, header }: Props = $props();

	const toggleKeys = formatKeys("Mod+\\");
	/** Rows that stand for no item of the workspace (a chat, a monitor, a view of the inbox): not dragged, nothing dropped on them. */
	const UNDRAGGABLE: ReadonlySet<string> = new Set(["chat", "monitor", "app", "insight", "view"]);
	/** How many rows Home's Recent lists before the workspace chat. */
	const RECENT_ROWS = 5;
	const workspace = $derived(session.workspace!);
	const canEdit = $derived(session.canEdit);
	const sheets = $derived(session.sheets);
	/** Docs with a public link: a globe on their rows. */
	const sharedDocs = $derived(session.workspace ? sharedDocsOf(session.workspace.id) : null);
	$effect(() => sharedDocs?.use());
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	$effect(() => session.attention.start());
	/** A chat of the item waits for an answer: "Needs input", in the warning colour. */
	const NEEDS_INPUT = { label: "Needs input", tone: "warn" } as const;
	const asking = (kind: "doc" | "prototype" | "research" | "canvas", id: string) => (session.attention.needsInput(kind, id) ? NEEDS_INPUT : undefined);

	/** Going somewhere from a drawer closes it. */
	function navigate(href: string): Promise<unknown> {
		const started = goto(href).catch(() => {});
		if (variant !== "beside") ontoggle(false);
		return started;
	}

	/** "Start work": the composer opens with only the pinned items as context. */
	function startWork() {
		session.work?.open();
		if (variant !== "beside") ontoggle(false);
	}

	// ── The rail ────────────────────────────────────────────────────────
	/** The workspace's own chats: messages there not yet read, on Workspace chat and the Chats badge. */
	const workspaceTabs = $derived(session.chats.tabs(null));
	const workspaceUnread = $derived(workspaceTabs.roomUnread);
	/** The place the list shows: from the page on screen (a goal's page is the Library). */
	const onGoal = $derived(page.url.pathname.startsWith(`${base}/g/`));
	const railPlace = $derived(railPlaceOf(place, onGoal));
	const RAIL: Record<RailPlaceId, { label: string; icon: IconName }> = {
		home: { label: "Home", icon: "home" },
		work: { label: "Work", icon: "layers" },
		library: { label: "Library", icon: "hash" },
		chats: { label: "Chats", icon: "chat" },
		files: { label: "Files", icon: "folder" },
		live: { label: "Live", icon: "activity" },
		feedback: { label: "Feedback", icon: "feedback" },
	};
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>([
		...tree.sorted(RAIL_PLACES.map((id) => ({ id, ...RAIL[id] }))).map((entry) => ({ id: entry.id, label: entry.label, icon: entry.icon, group: "places" as const, hidden: tree.isHidden(entry.id as NavItemId), fixed: !(HIDEABLE_PLACES as readonly string[]).includes(entry.id) })),
		...tree.sorted((["pinned", "goals", "docs", "prototypes", "canvases", "research"] as const).map((id) => ({ id, label: { pinned: "Pinned", goals: "Goals", docs: "Docs", prototypes: "Prototypes", canvases: "Canvases", research: "Research" }[id], icon: { pinned: "pin", goals: "target", docs: "file-text", prototypes: "square-dashed", canvases: "grid", research: "search" }[id] as IconName }))).map((entry) => ({ ...entry, group: "content" as const, hidden: tree.isHidden(entry.id) })),
	]);
	const foot = $derived<RailFootItem[]>([
		{ id: "repositories", label: workspace.repoCount ? `Repositories, ${workspace.repoCount}` : "Repositories", icon: "repo", current: place === "repos" },
		{ id: "people", label: people ? `People, ${people}` : "People", icon: "users" },
		{ id: "settings", label: "Settings", icon: "gear" },
	]);
	function footRow(id: string) {
		if (variant !== "beside") ontoggle(false);
		if (id === "people") onpeople();
		else if (id === "repositories") void navigate(`${base}/repos`);
		else void openSettings("general");
	}
	/**
	 * A rail place: its page, and the list shown again when it was hidden. The current place hides or shows its list and
	 * stays on the page, so a doc stays open.
	 */
	function goPlace(entry: RailPlace) {
		if (variant === "beside" && entry.current) return ontoggle(!open);
		if (variant === "beside" && !open) ontoggle(true);
		void navigate(entry.href);
	}
	const runner = $derived(!session.ready ? null : session.runnerOnline ? { label: "Runner connected", tone: "ok" as const, title: workspace.runner?.name } : { label: "Runner offline", tone: "danger" as const, title: workspace.runner?.name });

	// ── Docs ────────────────────────────────────────────────────────────
	/** The docs on screen, on any of their pages (a doc, an investigation, Uploads, a prototype). */
	const onDocs = $derived(place === "sheet" || place === "uploads" || place === "prototype");
	/** The docs and prototypes of the document on screen, from the page itself: archive, naming and what is open are decided there. */
	const screen = $derived(onDocs ? session.library : null);
	/** The document that keeps the docs on screen: null for the workspace's own, else one kept apart (undefined: none on screen). */
	const openHome = $derived(screen ? screen.library.host.homeId() : undefined);
	const homeKey = (home: string | null) => home ?? "workspace";
	const openDocs = $derived(screen ? libraryDocsProps(screen) : null);
	const openPrototypes = $derived(screen ? prototypeRows(screen, base) : null);
	/**
	 * The last live rows of each document's docs and prototypes. Leaving the doc page drops the live screen; until the
	 * server's list is read again these keep the tree as it was, so it does not redraw from a different source.
	 */
	let lastLive = $state.raw<Record<string, { docs: NavDoc[]; prototypes: NavDoc[] }>>({});
	$effect(() => {
		const home = openHome;
		const docs = openDocs?.docs;
		const prototypes = openPrototypes;
		if (home === undefined || !docs || !prototypes) return;
		untrack(() => (lastLive = { ...lastLive, [homeKey(home)]: { docs: docs.map((d) => ({ ...d, current: false })), prototypes: prototypes.map((d) => ({ ...d, current: false })) } }));
	});
	/** The server's list was read again: it is the truth, the kept rows go. */
	$effect(() => {
		void sheets?.library;
		untrack(() => {
			if (!screen) lastLive = {};
		});
	});
	/** Other docs are on screen: the library is read again. */
	$effect(() => {
		void openHome;
		untrack(() => void sheets?.loadLibrary());
	});

	/** The open project, on its own page. */
	const openProject = $derived(place === "project" ? session.openContainerDto : null);
	/** The projects in the order Work lists them: needs you, working, ready to merge, drafts; each keeps its order within. */
	const shownProjects = $derived.by(() => {
		const rank: Record<ProjectGroup, number> = { needs_you: 0, running: 1, review: 2, drafts: 3 };
		return session.containers.map((container) => ({ container, rank: rank[projectGroup(container)] })).sort((a, b) => a.rank - b.rank).map((entry) => entry.container);
	});
	/** Every doc, prototype, project, investigation and canvas of the workspace. Docs not on screen are listed from the server. */
	const sections = $derived.by(() => {
		const docs: NavDoc[] = [];
		const prototypes: NavDoc[] = [];
		const research: NavDoc[] = [];
		const canvases: NavDoc[] = [];
		// An investigation answers in a doc (one from before, on a sheet of its own).
		for (const sheet of sheets?.investigations ?? []) {
			const item = investigationOf(sheet, sheets);
			if (item) research.push({ id: item.sheetId, title: item.title, href: investigationHref(base, item, sheets), icon: "search", kind: "research", current: place === "sheet" && (item.docId ? !!screen && screen.library.docId === item.docId : session.sheetId === item.sheetId), running: item.state === "running", note: asking("research", item.sheetId), card: { kind: "Investigation", title: item.title, text: item.error ?? undefined, facts: [{ label: "State", value: item.state === "running" ? "Investigating" : item.state === "failed" ? "Failed" : "Finished" }, ...(item.blocksPosted !== null ? [{ label: "Findings", value: String(item.blocksPosted) }] : [])] }, menu: true });
		}
		for (const sheet of sheets?.canvases ?? []) sheet.id && canvases.push({ id: sheet.id, title: sheet.name || "Canvas", href: tabHref(base, sheet.id), icon: "grid", kind: "canvas", current: place === "sheet" && session.sheetId === sheet.id, note: asking("canvas", sheet.id), card: { kind: "Canvas", title: sheet.name || "Canvas", links: [{ label: "Open canvas", href: tabHref(base, sheet.id) }] }, menu: true });
		// The docs and prototypes of each document that keeps them: the workspace's own, then any kept apart.
		const library = sheets?.library ?? { docs: [], prototypes: [] };
		for (const home of sheets?.docHomes.map((sheet) => sheet.id) ?? [null]) {
			const isOpen = openHome === home;
			const kept = lastLive[homeKey(home)];
			const held = { docs: library.docs.filter((doc) => doc.sheetId === home), prototypes: library.prototypes.filter((row) => row.sheetId === home) };
			const homeDocs = isOpen && openDocs ? openDocs.docs : kept && !screen ? kept.docs : held.docs.map((doc): NavDoc => ({ id: doc.id, title: doc.title, href: libraryHref(base, home, { doc: doc.id }), icon: "file-text", untitled: doc.untitled, archived: doc.archived, menu: true }));
			const homePrototypes = isOpen && openPrototypes ? openPrototypes : kept && !screen ? kept.prototypes : held.prototypes.map((row): NavDoc => ({ id: row.id, title: row.title, href: prototypeHref(base, home, row.id), icon: "monitor", kind: "prototype", archived: row.archived, menu: true }));
			const docInfo = new Map(held.docs.map((doc) => [doc.id, doc]));
			const prototypeInfo = new Map(held.prototypes.map((row) => [row.id, row]));
			for (const doc of homeDocs) {
				const info = docInfo.get(doc.id);
				const edited = info?.createdAt ? relativeTime(info.createdAt) : "";
				docs.push({ ...doc, sheetId: home, note: doc.note ?? asking("doc", doc.id), ...(sharedDocs?.has(doc.id) ? { mark: { icon: "globe" as const, label: "Anyone with the link can view" } } : {}), card: { kind: "Doc", title: doc.title, text: info?.excerpt || undefined, facts: edited ? [{ label: "Created", value: edited }] : [] } });
			}
			for (const row of homePrototypes) {
				const info = prototypeInfo.get(row.id);
				// Its agent at work: from the page when its docs are on screen, else from the workspace's chats, so every page shows it.
				const running = isOpen && openPrototypes ? row.running : session.attention.working("prototype", row.id);
				prototypes.push({ ...row, running, sheetId: home, note: row.note ?? asking("prototype", row.id), ...(inProject(row.id, isOpen) ? { mark: { icon: "layers" as const, label: "In a project" } } : {}), card: { kind: "Prototype", title: row.title, image: info?.image ?? undefined, facts: info ? [{ label: "Round", value: String(info.round) }] : [] } });
			}
		}
		// Needs you first, then done, then drafts, then what is still running; each keeps its order within.
		const projects = shownProjects.map((container) => ({ ...projectRow(session, container, openProject?.id === container.id), selected: selection.has(container.id) }));
		// What is still working goes last; the rest keeps its order.
		const idle = <T extends { running?: boolean }>(list: T[]): T[] => [...list.filter((row) => !row.running), ...list.filter((row) => row.running)];
		return { docs, prototypes: idle(prototypes), projects, research: idle(research), canvases };
	});
	/**
	 * This workspace's pins, read from the account's preferences rather than `session.pins`: that object is made anew for
	 * each workspace without telling a derived that read the first one, so a pin added from a row's menu would show only
	 * after a reload.
	 */
	const pinList = $derived(preferences.value.pins?.[workspace.id] ?? []);
	/**
	 * The person's pins as rows: each resolved against what the sidebar lists; a pin whose target is gone is left out.
	 */
	const pinnedRows = $derived.by<NavDoc[]>(() => {
		const { docs, prototypes, projects, research } = sections;
		const rows: NavDoc[] = [];
		for (const pin of pinList) {
			if (pin.kind === "repo") {
				const row = repoRows.find((item) => item.id === pin.id);
				if (row) {
					// A pinned branch or pull request is its repository at that ref, its own row with the ref as a note.
					const at = pin.ref ? `@${pin.ref.type}:${pin.ref.number ?? pin.ref.name}` : "";
					rows.push({ ...row, id: `${row.id}${at}`, pinned: true, ref: refOfPin(pin), ...(pin.ref ? { note: { label: pin.ref.type === "pr" ? `#${pin.ref.number ?? pin.ref.name}` : pin.ref.name } } : {}) });
				}
				continue;
			}
			const list = pin.kind === "doc" ? docs : pin.kind === "prototype" ? prototypes : pin.kind === "project" ? projects : pin.kind === "research" ? research : null;
			if (list) {
				const row = list.find((item) => item.id === pin.id);
				if (row && !row.archived) rows.push({ ...row, pinned: true });
			} else if (pin.kind === "file" && pin.path) {
				rows.push({ id: `file:${pin.path}`, title: pin.label || pin.path.split("/").pop() || pin.path, href: `${base}/files`, icon: "file", kind: "file", pinned: true, menu: true, ref: refOfPin(pin) });
			} else if (pin.kind === "block") {
				if (sheets?.byId(pin.sheetId ?? null)) rows.push({ id: `block:${pin.id}`, title: pin.label || "Block", href: tabHref(base, pin.sheetId ?? null), icon: "square-dashed", kind: "block", pinned: true, menu: true, ref: refOfPin(pin) });
			}
		}
		return rows;
	});
	/** The repositories connected to the workspace, as rows: draggable like any row, onto Pinned, a doc, a project or the composer. */
	const repoRows = $derived.by<NavDoc[]>(() => {
		return sources.repos.map(({ repo }) => {
			const name = repo.fullName.split("/").pop() ?? repo.fullName;
			return { id: repo.id, title: name, href: `${base}/repos/${encodeURIComponent(repo.slug)}`, icon: "repo" as const, kind: "repo" as const, menu: true, ref: { kind: "repo" as const, id: repo.id, repoId: repo.id, label: name }, card: { kind: "Repository", title: repo.fullName, facts: [{ label: "Default branch", value: repo.defaultBranch ?? "main" }], links: [{ label: "Browse files", href: `${base}/repos/${encodeURIComponent(repo.slug)}` }] } };
		});
	});
	const pinnedKeys = $derived(new Set(pinList.filter((pin) => !pin.ref).map(pinKey)));
	const pinnedRepos = $derived(repoRows.map((row) => (pinnedKeys.has(`repo:${row.id}`) ? { ...row, pinned: true } : row)));
	/** The open projects a prototype is in: from its canvas when its docs are on screen, else from what each project links. */
	function projectsOf(prototypeId: string, onScreen: boolean): Set<string> {
		if (onScreen && screen) return new Set(prototypeProjects(screen.library.canvas, prototypeId).filter((p) => p.state === "active").map((p) => p.id));
		return new Set(session.containers.filter((container) => container.links?.includes(prototypeId)).map((container) => container.id));
	}
	const inProject = (prototypeId: string, onScreen: boolean) => projectsOf(prototypeId, onScreen).size > 0;
	/** The prototype on screen, and the projects it is in: their rows under Work are outlined while it is shown. */
	const shownPrototype = $derived.by(() => {
		if (place !== "prototype" || !screen?.prototypeId) return null;
		const block = screen.library.canvas.byId.get(screen.prototypeId);
		return { id: screen.prototypeId, title: (block && screen.library.titleOf(block)) || "The prototype" };
	});
	const shownIn = $derived(shownPrototype ? projectsOf(shownPrototype.id, true) : new Set<string>());
	/** The rows under Work: the open projects, pinned ones marked, and the projects of the prototype on screen outlined. */
	const workRows = $derived.by(() => mark(sections.projects, "project").map((row) => (shownIn.has(row.id) ? { ...row, related: true, mark: { icon: "monitor" as const, label: `${shownPrototype!.title} is on screen` } } : row)));
	/** How many projects have their agent at work, beside Work. */
	const working = $derived(session.containers.filter((container) => container.agentState === "running").length);
	/** A row of a section with its pin icon when pinned. */
	const mark = (list: NavDoc[], kind: "doc" | "prototype" | "project" | "research") => list.map((item) => (pinnedKeys.has(`${kind}:${item.id}`) ? { ...item, pinned: true } : item));
	/** The workspace's goals, the one on screen highlighted (`/g/<goal>`). */
	const goalRows = $derived.by<NavDoc[]>(() => {
		const path = page.url.pathname;
		const open = path.startsWith(`${base}/g/`) ? decodeURIComponent(path.slice(base.length + 3).split("/")[0] ?? "") : null;
		return (session.goals?.items ?? []).map((goal) => goalRow(base, goal, goal.id === open || goal.slug === open));
	});
	const goalIds = $derived(new Set(goalRows.map((row) => row.id)));
	/** Each goal's goal.md: listed under Goals as the goal itself, not again under Docs. */
	const goalDocs = $derived(goalDocIds(session.goals?.items));
	/** "+" starts the composer in the mode of the kind. */
	const start = (mode: WorkMode) => () => {
		session.work?.start({ mode });
		if (variant !== "beside") ontoggle(false);
	};
	const canStart = $derived(canEdit && !!session.work);
	const addDoc = $derived(openDocs?.onadddoc ?? (canEdit && sheets?.loaded ? () => void newDoc(session, base) : undefined));
	const folded = (id: NavKindSection["id"]) => tree.folded(id);
	/** "+" on Canvases: a new canvas, opened at once. */
	async function newCanvas() {
		if (!sheets) return;
		try {
			const made = await sheets.create("Canvas");
			if (variant !== "beside") ontoggle(false);
			await navigate(tabHref(base, made.id));
		} catch (error) {
			session.toast(error instanceof Error ? error.message : "The canvas could not be created", "error");
		}
	}

	// ── Home: needs you, pinned, recent ────────────────────────────────
	/** What waits for an answer: projects, goals, and docs, prototypes, research and canvases whose chat asks something. */
	const needsYou = $derived.by<NavDoc[]>(() => {
		const { docs, prototypes, research, canvases } = sections;
		const waiting: { row: NavDoc; kind: string; why: string }[] = [];
		for (const { row, container } of projectEntries) if (projectGroup(container) === "needs_you") waiting.push({ row, kind: "Project", why: nextStep(container) });
		for (const goal of session.goals?.items ?? []) {
			const row = goalRows.find((entry) => entry.id === goal.id);
			if (row && goal.needsYou) waiting.push({ row, kind: "Goal", why: goal.openQuestion ?? "waits for you" });
		}
		const asked = (rows: NavDoc[], kind: string) => rows.filter((row) => row.note === NEEDS_INPUT && !row.archived).map((row) => ({ row, kind, why: "waits for an answer" }));
		waiting.push(...asked(prototypes, "Prototype"), ...asked(docs, "Doc"), ...asked(research, "Investigation"), ...asked(canvases, "Canvas"));
		return needsYouRows(waiting);
	});
	/** The workspace's own chat, as a row: it opens beside the page. */
	const workspaceChatRow = $derived<NavDoc>({ id: "workspace-chat", title: "Workspace chat", href: `${base}/chats`, icon: "chat", kind: "chat", count: workspaceUnread || undefined, onselect: () => (session.openWorkspaceChat(), variant !== "beside" && ontoggle(false)) });
	/** What this person opened lately in this workspace, as the rows the sidebar has for them; the workspace chat last. */
	const recentRows = $derived.by<NavDoc[]>(() => {
		const { docs, prototypes, projects, research } = sections;
		const lists: Record<string, NavDoc[]> = { doc: docs, prototype: prototypes, project: projects, research };
		const found: NavDoc[] = [];
		for (const visit of listFor(preferences.value.recent ?? [], workspace.id)) {
			const row = lists[visit.kind]?.find((entry) => entry.id === visit.id);
			// The same item visited as two kinds (an investigation's doc) is one row.
			if (row && !row.archived && !found.some((entry) => entry.id === row.id)) found.push({ ...row, selected: false });
			if (found.length >= RECENT_ROWS) break;
		}
		return [...found, workspaceChatRow];
	});

	// ── Work: projects by what they wait for ───────────────────────────
	let workMine = $state(false);
	const me = $derived(auth.user?.id ?? null);
	/** The open projects with their rows, in the order Work lists them. */
	const projectEntries = $derived(shownProjects.map((container) => ({ container, row: workRows.find((row) => row.id === container.id)! })).filter((entry) => !!entry.row));
	const mineCount = $derived(projectEntries.filter((entry) => entry.container.createdBy?.id === me).length);

	/** The Library's docs and prototypes (and canvases) under another place's list, folded at first, to drag or drop onto. */
	function fromLibrary(withCanvases: boolean): NavKindSection {
		const items = [...mark(sections.docs.filter((doc) => !goalDocs.has(doc.id)), "doc"), ...mark(sections.prototypes, "prototype"), ...(withCanvases ? sections.canvases : [])].filter((row) => !row.archived);
		return { id: "library", label: "From the Library", items, folded: folded("library"), empty: "No docs or prototypes yet" };
	}

	// ── Library: goals, docs, prototypes, canvases, research ───────────
	let libraryQuery = $state("");
	let libraryKind = $state<"all" | "goals" | "docs" | "prototypes" | "canvases" | "research">("all");
	const LIBRARY_KINDS = [
		["goals", "Goals"],
		["docs", "Docs"],
		["prototypes", "Prototypes"],
		["canvases", "Canvases"],
		["research", "Research"],
	] as const;
	const librarySections = $derived.by<NavKindSection[]>(() => {
		const { docs, prototypes, canvases, research } = sections;
		const all: NavKindSection[] = tree.sorted<NavKindSection>([
			{ id: "goals", label: "Goals", items: goalRows, folded: folded("goals") },
			{ id: "docs", label: "Docs", items: mark(docs.filter((doc) => !goalDocs.has(doc.id)), "doc"), folded: folded("docs") },
			{ id: "prototypes", label: "Prototypes", items: mark(prototypes, "prototype"), folded: folded("prototypes") },
			{ id: "canvases", label: "Canvases", items: canvases, folded: folded("canvases") },
			{ id: "research", label: "Research", items: mark(research, "research"), folded: folded("research") },
		]).filter((section) => !tree.isHidden(section.id) && (libraryKind === "all" || section.id === libraryKind));
		const overview: Partial<Record<NavKindSection["id"], string>> = { docs: `${base}/docs`, prototypes: `${base}/prototypes`, canvases: `${base}/canvases` };
		return all.map((section) => {
			const href = overview[section.id];
			const total = section.items.filter((item) => !item.archived).length;
			// A kind chosen shows all of it; "All" cuts each kind to its first rows, with a link to its page.
			const more = href && libraryKind === "all" ? { label: `All ${total} ${section.label.toLowerCase()}`, href } : undefined;
			// The heading goes to the kind's page too: on a doc, the Library's square only hides or shows this list.
			return { ...cutSection(section, libraryQuery, more), href, current: !!href && page.url.pathname === href };
		});
	});

	// ── Live: monitors, apps, insights ─────────────────────────────────
	const monitorStore = $derived(railPlace === "live" ? monitorsOf(workspace.id) : null);
	$effect(() => monitorStore?.use(["flows", "cron", "environments", "boards"]));
	const liveMonitors = $derived.by<NavDoc[]>(() => {
		if (!monitorStore) return [];
		const env = new Map(monitorStore.environments.map((entry) => [entry.id, entry.name]));
		const flows = monitorStore.flows.filter((flow) => !!flow.liveAt).map((flow) => ({ id: flow.id, name: flow.name, failing: flow.active && flow.health === "failing", href: `${base}/monitors/flows/${flow.id}`, at: flow.failingSince ?? flow.updatedAt, environment: flow.environmentId ? (env.get(flow.environmentId) ?? null) : null }));
		const cron = monitorStore.cron.filter((monitor) => !!monitor.liveAt).map((monitor) => ({ id: monitor.id, name: monitor.name, failing: monitor.status === "failed" || monitor.status === "late" || monitor.status === "stuck", href: `${base}/monitors/cron/${monitor.id}`, at: monitor.lastPingAt, environment: null }));
		return monitorRows([...flows, ...cron]);
	});
	/** The workspace's own apps and their state, read while Live is open and again when one starts or stops. */
	let liveApps = $state.raw<{ repo: string; name: string; state: string | null }[]>([]);
	$effect(() => {
		if (railPlace !== "live") return;
		void apps;
		const ws = workspace.id;
		let stale = false;
		void appsApi
			.workspaceView(ws)
			.then((found) => {
				if (!stale) liveApps = (found as WorkspaceApps).apps.map((app) => ({ repo: app.repo, name: app.name, state: app.instance?.state ?? null }));
			})
			.catch(() => {});
		return () => (stale = true);
	});
	const liveSections = $derived.by<NavKindSection[]>(() => {
		const monitorsAll = liveMonitors;
		const failing = monitorsAll.filter((row) => row.note).length;
		const shown = monitorsAll.slice(0, Math.max(LIBRARY_ROWS, failing));
		const appRows = liveApps.map((app): NavDoc => ({ id: `${app.repo}/${app.name}`, title: app.name, href: `${base}/apps`, icon: "globe", kind: "app", note: app.state === "running" ? { label: "running", tone: "ok" } : app.state === "error" ? { label: "failed", tone: "danger" } : app.state ? { label: app.state, tone: "neutral" } : undefined, current: place === "apps" && false }));
		const boards = (monitorStore?.boards ?? []).map((board): NavDoc => ({ id: board.id, title: board.name, href: `${base}/monitors/insights/${board.id}`, icon: "table", kind: "insight", current: page.url.pathname.endsWith(`/insights/${board.id}`) }));
		return [
			{ id: "monitors", label: "Monitors", items: shown, total: monitorsAll.length, folded: folded("monitors"), more: monitorsAll.length > shown.length || monitorsAll.length === 0 ? { label: `All ${monitorsAll.length} monitors`, href: `${base}/monitors` } : undefined, empty: "No monitors yet" },
			{ id: "apps", label: "Apps", items: appRows, folded: folded("apps"), more: { label: "All apps", href: `${base}/apps` }, empty: "No apps set up" },
			{ id: "insights", label: "Insights", items: boards, folded: folded("insights"), more: { label: "All insights", href: `${base}/insights` }, empty: "No insights yet" },
		];
	});

	// ── Chats, Files, Feedback ─────────────────────────────────────────
	/** The workspace's other chats (of its docs) with messages not read here. */
	const unreadChats = $derived.by<NavDoc[]>(() =>
		workspaceTabs.chats
			.filter((chat) => chat.scope !== "workspace" && workspaceTabs.unread(chat.id) > 0)
			.map((chat) => ({ id: chat.id, title: chat.title || chat.blockTitle || "Chat", href: chat.docId ? `${base}?doc=${encodeURIComponent(chat.docId)}` : `${base}/chats`, icon: "chat", kind: "chat", count: workspaceTabs.unread(chat.id), detail: chat.blockTitle && chat.title ? chat.blockTitle : chat.docId ? "A doc's chat" : undefined })),
	);
	const pinnedFiles = $derived(pinnedRows.filter((row) => row.kind === "file").map((row) => ({ ...row, href: `${base}/files?path=${encodeURIComponent(row.ref?.kind === "file" ? (row.ref as { path?: string }).path ?? "" : row.id.replace(/^file:/, ""))}` })));
	const feedbackSections = $derived.by<NavKindSection[]>(() => {
		const views = session.feedbackViews;
		const on = place === "feedback";
		const source = views?.source ?? "feedback";
		const state = views?.state ?? "new";
		const view = (section: "sources" | "states", value: string, label: string, icon: IconName, number: number | undefined): NavDoc => {
			const params = section === "sources" ? { source: value, state } : { source, state: value };
			return { id: `${section}:${value}`, title: label, href: `${base}/feedback?source=${params.source}&state=${params.state}`, icon, kind: "view", count: number || undefined, current: on && (section === "sources" ? source === value : state === value) };
		};
		const sourceRows = ([["feedback", "Feedback", "feedback"], ["follow-ups", "Follow-ups", "layers"], ["all", "All", "list"]] as const).map(([value, label, icon]) => view("sources", value, label, icon, views?.sources[value]));
		const stateRows = ([["new", "New"], ["seen", "Seen"], ["in_progress", "In progress"], ["done", "Done"], ["all", "All states"]] as const).map(([value, label]) => view("states", value, label, value === "done" ? "check-circle" : "circle", value === "new" && !views ? session.feedbackNew : views?.states[value]));
		return [
			{ id: "sources", label: "Sources", items: sourceRows, folded: folded("sources") },
			{ id: "states", label: "State", items: stateRows, folded: folded("states") },
		];
	});

	// ── The list of the place on screen ────────────────────────────────
	/** An open canvas tab: the list is that canvas. */
	let outlineQuery = $state("");
	const list = $derived.by<NavList>(() => {
		if (tab) {
			const name = sheets?.byId(session.sheetId ?? null)?.name || "Canvas";
			return { id: "canvas", title: name, back: { label: "Back to Library", href: `${base}/canvases` }, onadd: canEdit && sheets ? newCanvas : undefined, addLabel: "New canvas", filter: { placeholder: "Find on this canvas", value: outlineQuery, oninput: (value) => {
					outlineQuery = value;
				} }, sections: [],
				// The docs and prototypes stay at hand on a canvas, folded under its outline, to drag onto it as before.
				after: [fromLibrary(false)] };
		}
		switch (railPlace) {
			case "work": {
				const entries = workMine ? projectEntries.filter((entry) => entry.container.createdBy?.id === me) : projectEntries;
				return {
					id: "work",
					title: "Work",
					onadd: canStart ? start("work") : undefined,
					addLabel: "New work",
					chips: [
						{ id: "all", label: "All", count: projectEntries.length, active: !workMine },
						{ id: "mine", label: "Mine", count: mineCount, active: workMine },
					],
					onchip: (id) => {
						workMine = id === "mine";
					},
					sections: workSections(entries, folded),
					links: [{ id: "closed", label: "Closed projects", href: `${base}/projects?closed=1` }],
					empty: workMine ? "None of your projects is open" : "No open projects",
				};
			}
			case "library":
				return {
					id: "library",
					title: "Library",
					addLabel: "New in the library",
					addMenu: [
						...(addDoc ? [{ id: "doc", label: "New doc", icon: "file-text" as const, onselect: () => (addDoc(), variant !== "beside" && ontoggle(false)) }] : []),
						...(canStart ? [{ id: "prototype", label: "New prototype", icon: "square-dashed" as const, onselect: start("prototype") }] : []),
						...(canEdit && sheets ? [{ id: "canvas", label: "New canvas", icon: "grid" as const, onselect: () => void newCanvas() }] : []),
						...(canStart ? [{ id: "goal", label: "Set a goal", icon: "target" as const, onselect: start("goal") }] : []),
					],
					filter: { placeholder: "Filter the library", value: libraryQuery, oninput: (value) => {
						libraryQuery = value;
					} },
					chips: [{ id: "all", label: "All", active: libraryKind === "all" }, ...LIBRARY_KINDS.filter(([id]) => !tree.isHidden(id)).map(([id, label]) => ({ id, label, active: libraryKind === id }))],
					onchip: (id) => {
						libraryKind = libraryKind === id && id !== "all" ? "all" : (id as typeof libraryKind);
					},
					// A prototype on screen: the projects it is in first, outlined as the old Work rows were.
					sections: shownIn.size ? [{ id: "projects", label: "Its projects", items: workRows.filter((row) => shownIn.has(row.id)), folded: false }, ...librarySections] : librarySections,
					empty: "Nothing in the library yet",
				};
			case "live":
				return { id: "live", title: "Live", sections: liveSections };
			case "chats":
				return { id: "chats", title: "Chats", sections: [{ id: "chats", label: "Workspace", items: [workspaceChatRow], folded: false }, { id: "unread", label: "Unread", items: unreadChats, folded: folded("unread"), empty: "No unread chats" }], links: [{ id: "all-chats", label: "All chats", href: `${base}/chats` }] };
			case "files":
				// A file dragged out of the Files view is dropped on a doc, prototype or canvas row, as before the split.
				return { id: "files", title: "Files", sections: [{ id: "files", label: "Pinned files", items: pinnedFiles, folded: folded("files"), pins: true, empty: "Pin a file from its ⋯ menu to keep it here" }], after: [fromLibrary(true)], links: [{ id: "all-files", label: "All files", href: `${base}/files` }] };
			case "feedback":
				return { id: "feedback", title: "Feedback", sections: feedbackSections };
		}
		if (place === "repos") return { id: "repos", title: "Repositories", sections: [{ id: "repos", label: "Connected", items: pinnedRepos, folded: folded("repos"), empty: "No repositories yet" }] };
		return {
			id: "home",
			title: "Home",
			sections: [
				{ id: "needs_you", label: "Needs you", items: needsYou, folded: folded("needs_you"), empty: "Nothing waits for you" },
				...(tree.isHidden("pinned") ? [] : [{ id: "pinned" as const, label: "Pinned", items: pinnedRows, folded: folded("pinned") }]),
				{ id: "recent", label: "Recent", items: recentRows, folded: folded("recent") },
			],
		};
	});
	/** One row per id in a section: the same item reached two ways (a pin and its kind, a visit as two kinds) is listed once. */
	const once = (items: NavDoc[]) => items.filter((item, index) => items.findIndex((other) => other.id === item.id) === index);
	/** The list with the rows selected marked, and the selection bar under the section they are in. */
	const shownList = $derived<NavList>({
		...list,
		sections: list.sections.map((listed) => ({ ...listed, items: once(listed.items) })).map((section, _, all) => {
			if (picked.length && section.items.some((item) => item.kind === "project" && selection.has(item.id))) {
				const last = [...all].reverse().find((other) => other.items.some((item) => item.kind === "project" && selection.has(item.id)));
				return { ...section, items: section.items.map((item) => (item.kind === "project" && selection.has(item.id) ? { ...item, selected: true } : item)), footer: last?.id === section.id ? selectionBar : undefined };
			}
			if (section.id === rowsSection && rowsPicked.length) return { ...section, items: section.items.map((item) => (rows.has(item.id) ? { ...item, selected: true } : item)), footer: rowsBar };
			return section;
		}),
	});
	/** The open doc, prototype, project or investigation: its section unfolds, once. */
	$effect(() => {
		const { docs, prototypes, research, canvases } = sections;
		const lists = { docs, prototypes, research, canvases } as const;
		let found: [NavKindSection["id"], string] | null = null;
		for (const kind of ["docs", "prototypes", "research", "canvases"] as const) {
			const row = lists[kind].find((item) => item.current);
			if (row) (found = [kind, row.id]);
		}
		untrack(() => tree.reveal(found?.[0] ?? null, found?.[1] ?? null));
	});
	/** The item on screen is a visit: Home's "Recently opened" lists it. Only the sidebar beside the page records. */
	$effect(() => {
		if (variant !== "beside") return;
		const { docs, prototypes, projects, research } = sections;
		const kinds = [["doc", docs], ["prototype", prototypes], ["project", projects], ["research", research]] as const;
		for (const [kind, rows] of kinds) {
			const row = rows.find((item) => item.current);
			if (row) untrack(() => recordVisit({ kind, id: row.id, workspace: workspace.id, title: row.title }));
		}
	});
	// ── The rail's badges: what needs attention, whatever the list shows ──
	const count = (value: number | undefined, label: string): RailBadge | null => (value ? { kind: "count", value, label: `${value} ${label}` } : null);
	const badges = $derived<Record<RailPlaceId, RailBadge | null>>({
		home: needsYou.length ? { kind: "warn", value: needsYou.length, label: `${needsYou.length} need you` } : null,
		work: count(working, "working"),
		library: null,
		chats: count(workspaceUnread + unreadChats.reduce((sum, chat) => sum + (chat.count ?? 0), 0), "unread"),
		live: monitors?.note?.tone === "danger" ? { kind: "mark", label: monitors.note.label } : null,
		feedback: count(session.feedbackNew, "new"),
		files: null,
	});
	const rail = $derived<RailPlace[]>(
		tree
			.sorted(RAIL_PLACES.map((id) => ({ id, ...RAIL[id], href: railHref(base, id), current: railPlace === id, badge: badges[id] })))
			.filter((entry) => !tree.isHidden(entry.id as NavItemId)),
	);

	// ── Several projects at once ────────────────────────────────────
	// ⌘/Ctrl-click toggles a project, Shift-click selects the rows between; a bar under the list acts on them (project-bulk).
	const store = $derived(session.containerState);
	const selection = new Selection();
	const bulk = $derived(new ProjectBulk(session, selection));
	/** In the order of the rows on screen, which a Shift-click range follows. */
	const projectIds = $derived(shownProjects.map((container) => container.id));
	$effect(() => selection.prune(projectIds));
	const picked = $derived(selection.ordered(projectIds).map((id) => session.containers.find((container) => container.id === id)!));

	function selectProject(item: NavDoc, how: NavSelectHow) {
		const open = openProject?.id ?? null;
		if (how === "range") selection.range(projectIds, item.id, open);
		else if (how === "pick") selection.toggle(item.id);
		else selection.toggle(item.id, projectIds, open);
	}

	// The rows of any other section (goals, docs, prototypes, canvases, pinned, repositories) are selected the same way,
	// in one section at a time: selecting in another section, or among the projects, starts afresh.
	const rows = new Selection();
	let rowsSection = $state<BulkSection | null>(null);
	/** The rows of the section the selection is in, in the order on screen. */
	const rowsOrder = $derived(list.sections.find((section) => section.id === rowsSection)?.items ?? []);
	const rowsPicked = $derived(rows.ordered(rowsOrder.map((item) => item.id)).map((id) => rowsOrder.find((item) => item.id === id)!));
	$effect(() => rows.prune(rowsOrder.map((item) => item.id)));

	/**
	 * A selection started by touch (a long press, or "Select" in a row's menu): until it is empty, a tap on a row of its
	 * section selects that row or takes it out, as a phone has no ⌘/Ctrl to add to it.
	 */
	let picking = $state(false);
	const selecting = $derived(!picking ? null : picked.length ? "projects" : rowsPicked.length ? rowsSection : null);
	$effect(() => {
		if (!picked.length && !rowsPicked.length) picking = false;
	});

	function selectRow(item: NavDoc, how: NavSelectHow, section: NavKindSection["id"] | null) {
		if (how === "pick") picking = true;
		if (!section || section === "projects" || item.kind === "project") {
			rows.clear();
			return selectProject(item, how);
		}
		selection.clear();
		if (rowsSection !== section) rows.clear();
		rowsSection = section;
		const order = rowsOrder.map((row) => row.id);
		const open = rowsOrder.find((row) => row.current)?.id ?? null;
		if (how === "range") rows.range(order, item.id, open);
		else if (how === "pick") rows.toggle(item.id);
		else rows.toggle(item.id, order, open);
	}

	/** What a row's ⋯ menu and a drag do with it. */
	const items = $derived(new NavItemActions(session, base, navigate));
	const rowsBulk = $derived(new NavBulk(session, items, () => rows.clear()));
	// The row is named by its own title in the toasts, not by the dragged item's label.
	registerNavDropTargets((kind, targetId, item) => items.attach(items.targetRef(kind as AttachTarget, targetId), workRefOfItem(item) ?? (refFieldsOfItem(item) as WorkRef)));
	/** A drop on a row, through the row kind's registered target: what it takes goes to its natural place, a refusal says why. */
	async function dropOnTarget(target: NavDoc, ref: WorkRef) {
		const kind = target.kind ?? "doc";
		const { items: taken, refusal } = acceptedBy(kind, target.id, [itemOfWorkRef(ref)]);
		if (!taken.length) return session.toast(refusal ?? "That cannot be dropped here.", "error");
		await dropTargetOf(kind)?.quick(taken, { targetId: target.id });
	}

	// ── On this tab: a canvas tab's blocks ──────────────────────────────
	const tab = $derived(place === "sheet" && !screen ? session.openTab : null);
	const outlineAll = $derived<ListItem[]>(tab ? outlineItems(tab.blocks(), { titleOf: (block) => tab.titleOf(block), stateOf: (block) => tab.stateOf?.(block) }) : []);
	/** "Find on this canvas": the blocks whose title holds what is typed, with the groups they are in. */
	const outline = $derived.by<ListItem[]>(() => {
		const needle = outlineQuery.trim().toLowerCase();
		if (!needle) return outlineAll;
		const keep = (items: ListItem[]): ListItem[] =>
			items.flatMap((item) => {
				const children = keep(item.children ?? []);
				return item.title.toLowerCase().includes(needle) || children.length ? [{ ...item, children }] : [];
			});
		return keep(outlineAll);
	});
	const outlineCount = $derived.by(() => {
		const count = (items: ListItem[]): number => items.reduce((sum, item) => sum + (item.selects ? 0 : 1 + count(item.children ?? [])), 0);
		return count(outline);
	});
	let foldedRows = $state.raw<ReadonlySet<string>>(new Set());
	function fold(id: string) {
		const next = new Set(foldedRows);
		if (!next.delete(id)) next.add(id);
		foldedRows = next;
	}
	/** A click shows the block; with ⌘/Ctrl it is added to (or taken from) the selection. */
	function pick(item: ListItem, event: MouseEvent) {
		if (!tab) return;
		const id = item.selects ?? item.id;
		if (event.metaKey || event.ctrlKey || event.shiftKey) {
			const now = new Set(tab.selected());
			if (!now.delete(id)) now.add(id);
			return tab.select([...now]);
		}
		tab.show(id);
		if (variant !== "beside") ontoggle(false);
	}
	function outlineKey(event: KeyboardEvent) {
		const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-list-row]");
		if (!el || event.target !== el) return;
		const rows = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-list-row]")];
		const at = rows.indexOf(el);
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
		} else if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			el.click();
		}
	}
</script>

{#snippet outlineRows(items: ListItem[], depth: number)}
	{#each items as item (item.id)}
		{@const unfolded = item.children?.length ? !foldedRows.has(item.id) : undefined}
		<ListRow {item} {depth} compact selected={!!tab?.selected().has(item.selects ?? item.id) && !item.selects} expanded={unfolded} tabbable={depth === 0 && item.id === outline[0]?.id} onselect={(event) => pick(item, event)} ontoggle={() => fold(item.id)} />
		{#if unfolded && item.children}{@render outlineRows(item.children, depth + 1)}{/if}
	{/each}
{/snippet}

<WorkspaceNav
	{open}
	{variant}
	{rail}
	onplace={goPlace}
	onholdplace={canEdit ? (entry) => void goto(entry.href) : undefined}
	list={shownList}
	oncustomize={() => (customizing = true)}
	onkindfold={(kind) => tree.fold(kind)}
	{foot}
	onfoot={footRow}
	{runner}
	{itemMenu}
	selectable={["project", "pinned", "goals", "docs", "prototypes", "repos", "canvases"]}
	onitemselect={selectRow}
	{selecting}
	onitemrename={(item, title) => items.rename(item, title)}
	onitemdrag={(item, event) => (goalIds.has(item.id) || UNDRAGGABLE.has(item.kind ?? "doc") ? event.preventDefault() : items.drag(item, event))}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void dropOnTarget(target, ref) : undefined}
	attachable={(target) => !UNDRAGGABLE.has(target.kind ?? "doc") && !!dropTargetOf(target.kind ?? "doc")}
	onholdopen={(target) => {
		// Held over a row for a moment: its page opens and the drag goes on there (a doc takes it at the pointer). A row without a kind is a doc, as the nav draws it.
		if (!UNDRAGGABLE.has(target.kind ?? "doc") && dropTargetOf(target.kind ?? "doc") && target.href) void navigate(target.href);
	}}
	onnavigate={(href) => void navigate(href)}
	{ontoggle}
	{width}
	{resize}
	{toggleKeys}
	onstartwork={canEdit && session.work ? startWork : undefined}
	startWorkKeys={formatKeys("Mod+J")}
	{header}
	outline={tab ? outlineSection : undefined}
	{outlineCount}
	outlineFolded={tab ? tree.folded("outline") : false}
/>

{#snippet selectionBar()}
	<SelectionBar label="Selected projects" class="mx-1 mt-1" count={picked.length} actions={canEdit ? bulkActions(picked) : []} running={bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => bulk.ask(id, picked)} onclear={() => selection.clear()} />
{/snippet}

{#snippet rowsBar()}
	<SelectionBar label={`Selected ${rowsSection === "repos" ? "repositories" : (rowsSection ?? "items")}`} class="mx-1 mt-1" count={rowsPicked.length} actions={rowsSection ? rowsBulk.actions(rowsSection, rowsPicked) : []} running={rowsBulk.running} onaction={(id) => rowsSection && rowsBulk.ask(id, rowsSection, rowsPicked)} onclear={() => rows.clear()} />
{/snippet}

{#if rowsBulk.confirming}
	{@const ask = rowsBulk.confirming}
	<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="danger" busy={rowsBulk.running !== null} onconfirm={() => void rowsBulk.confirm()} oncancel={() => (rowsBulk.confirming = null)}>
		{#if ask.rows.length > 1}
			<ul class="m-0 mt-[6px] flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-panel bg-bg p-[8px]" data-bulk-confirm-list>
				{#each ask.rows as row (row.id)}<li class="min-w-0 truncate text-small text-fg">{row.title}</li>{/each}
			</ul>
		{/if}
	</ConfirmDialog>
{/if}

<ProjectBulkDialogs {bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => void openSettings("general")} />

{#if customizing}
	<SidebarCustomizeDialog items={customizable} ontoggle={(id, hidden) => tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => tree.move(ids, id, by)} onreset={() => (tree.showAll(), tree.resetOrder())} onclose={() => (customizing = false)} />
{/if}

{#snippet itemMenu({ item, anchor, point, onclose, rename, select }: NavItemMenuArgs)}
	{@const model = items.menu(item, rename)}
	<!-- A goal closes and is deleted through the same confirm as the bulk bar's. -->
	{@const goal = item.kind === "goal" && canEdit ? { onarchive: () => rowsBulk.ask("close", "goals", [item]), ondelete: () => rowsBulk.ask("delete", "goals", [item]) } : {}}
	<NavItemMenu {anchor} {point} href={item.onselect ? undefined : item.href} title={item.title} icon={item.icon} {onclose} {...model} {...goal} selected={!!item.selected} onselect={select} />
{/snippet}

{#snippet outlineSection()}
	{#if outline.length}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div role="tree" tabindex="-1" aria-label="Blocks on this tab" class="flex flex-col gap-0.5" data-tab-outline onkeydown={outlineKey}>
			{@render outlineRows(outline, 0)}
		</div>
	{:else}
		<p class="m-0 px-2 py-1 text-small text-fg-muted" data-tab-outline="empty">{outlineQuery.trim() ? "No block matches" : "Nothing on this tab yet."}</p>
	{/if}
{/snippet}
