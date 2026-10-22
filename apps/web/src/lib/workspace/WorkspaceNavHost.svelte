<script lang="ts">
	/*
	 * The one sidebar of a workspace, the same tree on every page: Home, the chats, Files (a page of its own) and Work, a
	 * place with its open projects under it, then Monitors, Insights, Apps and Feedback, then Docs, Prototypes,
	 * Investigate and Canvases as sections of their own, each listing every item of the workspace (every row
	 * with a ⋯ menu and draggable into the work composer, each section with a "+" that starts the composer in its mode),
	 * and at the foot Repositories, People, Settings and the runner's state. On a canvas its blocks follow as a tree
	 * ("On this tab").
	 * Collapsed it is a rail of icons. It sits beside the page on every page, so going somewhere never moves it; a
	 * narrow window and a phone have it as a drawer.
	 */

	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { dropTargetOf, ListRow, refFieldsOfItem, type WorkRef, NavItemMenu, SidebarCustomizeDialog, WorkspaceNav, type SidebarCustomizeItem, type ListItem, type NavDoc, type NavFootRow, type NavKindSection, type WorkMode, type NavItemMenuArgs, type NavPlace, type NavSelectHow, type StatusTone } from "@yard/shared/ui";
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
	import { ProjectSelection } from "./project-selection.svelte.ts";
	import { bulkActions, ProjectBulk } from "./project-bulk.svelte.ts";
	import { NavBulk, type BulkSection } from "./nav-bulk.svelte.ts";
	import { ConfirmDialog } from "@yard/shared/ui";
	import CloseProjectsDialog from "./CloseProjectsDialog.svelte";
	import RowSelectionBar from "./RowSelectionBar.svelte";
	import QueueMergeDialog from "./QueueMergeDialog.svelte";
	import type { NavItemId, NavTree } from "./nav-tree.svelte.ts";
	import { projectGroup, type ProjectGroup } from "./project-groups.ts";
	import { tabHref, type WorkspacePlace } from "./places.ts";
	import { prototypeProjects } from "#lib/prototypes/projects.ts";
	import { recordVisit } from "./recent.svelte.ts";
	import { relativeTime } from "./time.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";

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

	const toggleKeys = formatKeys("Mod+B");
	const workspace = $derived(session.workspace!);
	const canEdit = $derived(session.canEdit);
	const sheets = $derived(session.sheets);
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

	// ── Places ──────────────────────────────────────────────────────────
	/** The workspace's own chats: messages there not yet read, for "Workspace chat · 2 new". */
	const workspaceUnread = $derived(session.chats.tabs(null).roomUnread);

	const places = $derived.by<NavPlace[]>(() => [
		{ id: "home", label: "Home", icon: "home", href: `${base}/home`, current: place === "home" || place === "start" },
		{ id: "workspace-chat", label: "Workspace chat", icon: "chat", href: `${base}/home`, onselect: () => (session.openWorkspaceChat(), variant !== "beside" && ontoggle(false)), ...(workspaceUnread ? { note: { label: `${workspaceUnread} new`, tone: "neutral" as const } } : {}) },
		{ id: "chats", label: "All chats", icon: "list", href: `${base}/chats`, current: place === "chats" },
		{ id: "files", label: "Files", icon: "folder", href: `${base}/files`, current: place === "files" },
		// Work is a place: its page lists every project, and its open projects are the rows under it.
		{ id: "work", label: "Work", icon: "layers", href: `${base}/projects`, current: place === "projects", ...(working ? { note: { label: `${working} working`, tone: "neutral" as const } } : {}), items: workRows, section: "projects", footer: picked.length ? selectionBar : undefined },
	]);
	const lowerAll = $derived<NavPlace[]>([
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, current: place === "monitors", count: monitors?.count, note: monitors?.note },
		{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
		{ id: "apps", label: "Apps", icon: "globe", href: `${base}/apps`, current: place === "apps", note: apps ? { label: `${apps} running`, tone: "neutral" } : undefined },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: `${base}/feedback`, current: place === "feedback", count: session.feedbackNew || undefined },
	]);
	/** What the person hid is not listed; the pages still open by address. */
	const lower = $derived(tree.sorted(lowerAll.filter((place) => !tree.isHidden(place.id as NavItemId))));
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>(tree.sorted([
		...lowerAll.map((place) => ({ id: place.id, label: place.label, icon: place.icon, group: "places" as const, hidden: tree.isHidden(place.id as NavItemId) })),
		...(["pinned", "goals", "docs", "prototypes", "repos", "canvases"] as const).map((id) => ({ id, label: { pinned: "Pinned", goals: "Goals", docs: "Docs", prototypes: "Prototypes", repos: "Repositories", canvases: "Canvases" }[id], icon: { pinned: "pin", goals: "target", docs: "file-text", prototypes: "square-dashed", repos: "repo", canvases: "layout-grid" }[id] as SidebarCustomizeItem["icon"], group: "content" as const, hidden: tree.isHidden(id) })),
	]));
	const foot = $derived<NavFootRow[]>([
		{ id: "repositories", label: "Repositories", icon: "repo", count: workspace.repoCount || undefined },
		{ id: "people", label: "People", icon: "users", count: people || undefined },
		{ id: "settings", label: "Settings", icon: "gear" },
	]);
	function footRow(id: string) {
		if (variant !== "beside") ontoggle(false);
		if (id === "people") onpeople();
		else if (id === "repositories") void navigate(`${base}/repos`);
		else void openSettings("general");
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
	/** The projects in the order the Work section shows them: needs you first, then done, then drafts, then what is still running; each keeps its order within. */
	const shownProjects = $derived.by(() => {
		const rank: Record<ProjectGroup, number> = { needs_you: 0, review: 1, drafts: 2, running: 3 };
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
				docs.push({ ...doc, sheetId: home, note: doc.note ?? asking("doc", doc.id), card: { kind: "Doc", title: doc.title, text: info?.excerpt || undefined, facts: edited ? [{ label: "Created", value: edited }] : [] } });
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
	 * The person's pins as rows: each resolved against what the sidebar lists; a pin whose target is gone is left out.
	 * Blocks pinned on a canvas (the agent's context pins) are not listed: the sidebar shows only pins it can take off.
	 */
	const pinnedRows = $derived.by<NavDoc[]>(() => {
		const { docs, prototypes, projects, research } = sections;
		const rows: NavDoc[] = [];
		for (const pin of session.pins.list) {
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
	const pinnedKeys = $derived(new Set(session.pins.list.filter((pin) => !pin.ref).map(pinKey)));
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
	const listed = $derived.by<NavKindSection[]>(() => {
		const { docs, prototypes, canvases } = sections;
		/** "+" starts the composer in the mode of the kind. */
		const start = (mode: WorkMode) => () => {
			session.work?.start({ mode });
			if (variant !== "beside") ontoggle(false);
		};
		const add = canEdit && !!session.work;
		const addDoc = openDocs?.onadddoc ?? (canEdit && sheets?.loaded ? () => void newDoc(session, base) : undefined);
		const fold = (id: NavKindSection["id"]) => tree.folded(id);
		return tree.sorted<NavKindSection>([
			{ id: "pinned", label: "Pinned", items: pinnedRows, folded: fold("pinned") },
			{ id: "goals", label: "Goals", items: goalRows, folded: fold("goals"), addLabel: "Set a goal", onadd: add ? start("goal") : undefined },
			{ id: "docs", label: "Docs", href: `${base}/docs`, current: place === "docs", items: mark(docs.filter((doc) => !goalDocs.has(doc.id)), "doc"), folded: fold("docs"), addLabel: "New doc", onadd: addDoc ? () => (addDoc(), variant !== "beside" && ontoggle(false)) : undefined },
			{ id: "prototypes", label: "Prototypes", href: `${base}/prototypes`, current: place === "prototypes", items: mark(prototypes, "prototype"), folded: fold("prototypes"), addLabel: "New prototype", onadd: add ? start("prototype") : undefined },
			{ id: "repos", label: "Repositories", href: `${base}/repos`, current: place === "repos", items: pinnedRepos, folded: fold("repos") },
			{ id: "canvases", label: "Canvases", href: `${base}/canvases`, current: place === "canvases", items: canvases, folded: fold("canvases"), addLabel: "New canvas", onadd: canEdit && sheets ? newCanvas : undefined },
		]).filter((section) => !tree.isHidden(section.id));
	});
	/** The sections with the rows selected in them marked, and the selection bar under the one they are in. */
	const kinds = $derived(listed.map((section) => (section.id !== "projects" && section.id === rowsSection && rowsPicked.length ? { ...section, items: section.items.map((item) => (rows.has(item.id) ? { ...item, selected: true } : item)), footer: rowsBar } : section)));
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
	/** A folded section whose own page is open shows its rows meanwhile, and folds again when the page changes. */
	$effect(() => {
		const current = kinds.find((section) => section.current)?.id ?? null;
		untrack(() => tree.peek(current));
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
	// ── Several projects at once ────────────────────────────────────
	// ⌘/Ctrl-click toggles a project, Shift-click selects the rows between; a bar under the list acts on them (project-bulk).
	const store = $derived(session.containerState);
	const selection = new ProjectSelection();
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
	const rows = new ProjectSelection();
	let rowsSection = $state<BulkSection | null>(null);
	/** The rows of the section the selection is in, in the order on screen. */
	const rowsOrder = $derived(listed.find((section) => section.id === rowsSection)?.items ?? []);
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
		if (!section || section === "projects") {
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
	registerNavDropTargets((kind, targetId, item) => items.attach(items.targetRef(kind as AttachTarget, targetId), refFieldsOfItem(item) as WorkRef));

	// ── On this tab: a canvas tab's blocks ──────────────────────────────
	const tab = $derived(place === "sheet" && !screen ? session.openTab : null);
	const outline = $derived<ListItem[]>(tab ? outlineItems(tab.blocks(), { titleOf: (block) => tab.titleOf(block), stateOf: (block) => tab.stateOf?.(block) }) : []);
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
	{places}
	{lower}
	{kinds}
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
	onitemdrag={(item, event) => (goalIds.has(item.id) ? event.preventDefault() : items.drag(item, event))}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void items.attach(items.ref(target), ref) : undefined}
	attachable={(target) => !!dropTargetOf(target.kind ?? "doc")}
	onholdopen={(target) => {
		// Held over a row for a moment: its page opens and the drag goes on there (a doc takes it at the pointer). A row without a kind is a doc, as the nav draws it.
		if (dropTargetOf(target.kind ?? "doc") && target.href) void navigate(target.href);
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
/>

{#snippet selectionBar()}
	<RowSelectionBar label="Selected projects" class="mx-1 mt-1" count={picked.length} actions={canEdit ? bulkActions(picked) : []} running={bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => bulk.ask(id, picked)} onclear={() => selection.clear()} />
{/snippet}

{#snippet rowsBar()}
	<RowSelectionBar label={`Selected ${rowsSection === "repos" ? "repositories" : (rowsSection ?? "items")}`} class="mx-1 mt-1" count={rowsPicked.length} actions={rowsSection ? rowsBulk.actions(rowsSection, rowsPicked) : []} running={rowsBulk.running} onaction={(id) => rowsSection && rowsBulk.ask(id, rowsSection, rowsPicked)} onclear={() => rows.clear()} />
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

{#if bulk.queueing}
	<QueueMergeDialog
		titles={bulk.queueing.items.map((container) => container.title)}
		skipped={bulk.queueing.skipped}
		waitForChecks={!!workspace.mergeQueueWaitForChecks}
		busy={!!store?.busy?.startsWith("queue:")}
		onconfirm={(options) => void bulk.queue(options)}
		oncancel={() => (bulk.queueing = null)}
		onsettings={() => {
			bulk.queueing = null;
			void openSettings("general");
		}}
	/>
{/if}

{#if bulk.closing}
	<CloseProjectsDialog titles={bulk.closing.map((container) => container.title)} busy={bulk.running === "close"} onconfirm={() => void bulk.close()} oncancel={() => (bulk.closing = null)} />
{/if}

{#if customizing}
	<SidebarCustomizeDialog items={customizable} ontoggle={(id, hidden) => tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => tree.move(ids, id, by)} onreset={() => (tree.showAll(), tree.resetOrder())} onclose={() => (customizing = false)} />
{/if}

{#snippet itemMenu({ item, anchor, onclose, rename, select }: NavItemMenuArgs)}
	{@const model = items.menu(item, rename)}
	<!-- A goal closes and is deleted through the same confirm as the bulk bar's. -->
	{@const goal = item.kind === "goal" && canEdit ? { onarchive: () => rowsBulk.ask("close", "goals", [item]), ondelete: () => rowsBulk.ask("delete", "goals", [item]) } : {}}
	<NavItemMenu {anchor} title={item.title} icon={item.icon} {onclose} {...model} {...goal} selected={!!item.selected} onselect={select} />
{/snippet}

{#snippet outlineSection()}
	{#if outline.length}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div role="tree" tabindex="-1" aria-label="Blocks on this tab" class="flex flex-col gap-0.5" data-tab-outline onkeydown={outlineKey}>
			{@render outlineRows(outline, 0)}
		</div>
	{:else}
		<p class="m-0 px-2 py-1 text-small text-fg-muted" data-tab-outline="empty">Nothing on this tab yet.</p>
	{/if}
{/snippet}
