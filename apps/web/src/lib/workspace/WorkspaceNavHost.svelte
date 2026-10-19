<script lang="ts">
	/*
	 * The one sidebar of a workspace, the same tree on every page: Home and Files (a page of its own), then Monitors, Insights, Apps and Feedback, then Docs, Prototypes,
	 * Projects and Investigate as sections of their own, each listing every item of the workspace across boards (every
	 * row with a ⋯ menu and draggable into the work composer, each section with a "+" that starts the composer in its
	 * mode), and at the foot Repositories, People, Settings and the runner's state. Boards are not in the sidebar: a
	 * board is reached from an item's own link. On a canvas tab the tab's blocks follow as a tree ("On this tab").
	 * Collapsed it is a rail of icons. It sits beside the page on every page, so going somewhere never moves it; a
	 * narrow window and a phone have it as a drawer.
	 */

	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { dropTargetOf, ListRow, refFieldsOfItem, type WorkRef, NavItemMenu, SidebarCustomizeDialog, WorkspaceNav, type SidebarCustomizeItem, type ListItem, type NavBoardDoc, type NavFootRow, type NavKindSection, type WorkMode, type NavItemMenuArgs, type NavPlace, type StatusTone } from "@yard/shared/ui";
	import { boardDocsProps } from "#lib/board/nav-props.svelte.ts";
	import { boardHref } from "#lib/board/screen.svelte.ts";
	import { outlineItems } from "#lib/canvas/list-rows.ts";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { pinKey, refOfPin } from "#lib/state/pins.ts";
	import { newDocOnFirstBoard } from "./new-doc.ts";
	import { registerNavDropTargets } from "./drop-targets.ts";
	import { investigationHref, investigationOf } from "./investigations.ts";
	import { goalRow, NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
	import { ProjectSelection } from "./project-selection.svelte.ts";
	import QueueMergeDialog from "./QueueMergeDialog.svelte";
	import type { NavItemId, NavTree } from "./nav-tree.svelte.ts";
	import { projectGroup, type ProjectGroup } from "./project-groups.ts";
	import { tabHref, type WorkspacePlace } from "./places.ts";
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
	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: `${base}/home`, current: place === "home" || place === "start" },
		{ id: "files", label: "Files", icon: "folder", href: `${base}/files`, current: place === "files" },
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
		...(["pinned", "goals", "docs", "prototypes", "projects", "repos", "canvases"] as const).map((id) => ({ id, label: { pinned: "Pinned", goals: "Goals", docs: "Docs", prototypes: "Prototypes", projects: "Work", repos: "Repositories", canvases: "Canvases" }[id], icon: { pinned: "pin", goals: "target", docs: "file-text", prototypes: "square-dashed", projects: "folder", repos: "repo", canvases: "layout-grid" }[id] as SidebarCustomizeItem["icon"], group: "content" as const, hidden: tree.isHidden(id) })),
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

	// ── Boards ──────────────────────────────────────────────────────────
	/** The tab last shown on each board in this page's life: a board's row goes back to it. */
	let lastTab = $state.raw<Record<string, string | null>>({});
	/** The board on screen, on any of its pages (a doc, an investigation, Uploads, a prototype). */
	const onBoard = $derived(place === "board" || place === "uploads" || place === "prototype");
	const openBoard = $derived(onBoard ? sheets?.boardOf(session.sheetId) : undefined);
	$effect(() => {
		const board = openBoard;
		const tab = session.sheetId;
		if (place === "board" && board && lastTab[board.id] !== tab) lastTab = { ...lastTab, [board.id]: tab };
	});
	/** The open board's docs and prototypes, from the board on screen: archive, naming and what is open are decided there. */
	const screen = $derived(onBoard ? session.board : null);
	const openDocs = $derived(screen ? boardDocsProps(screen) : null);
	const openPrototypes = $derived(screen ? prototypeRows(screen, base) : null);
	/**
	 * The last live rows of each board's docs and prototypes. Leaving the board page drops the live screen; until the
	 * server's list is read again these keep the tree as it was, so it does not redraw from a different source.
	 */
	let lastLive = $state.raw<Record<string, { docs: NavBoardDoc[]; prototypes: NavBoardDoc[] }>>({});
	$effect(() => {
		const board = openBoard;
		const docs = openDocs?.docs;
		const prototypes = openPrototypes;
		if (!board || !docs || !prototypes) return;
		untrack(() => (lastLive = { ...lastLive, [board.id]: { docs: docs.map((d) => ({ ...d, current: false })), prototypes: prototypes.map((d) => ({ ...d, current: false })) } }));
	});
	/** The server's list was read again: it is the truth, the kept rows go. */
	$effect(() => {
		void sheets?.boardItems;
		untrack(() => {
			if (!screen) lastLive = {};
		});
	});
	/** Another board is on screen: what the boards hold is read again. */
	$effect(() => {
		void openBoard?.id;
		untrack(() => void sheets?.loadItems());
	});

	/** The open project, on its own page. */
	const openProject = $derived(place === "project" ? session.openContainerDto : null);
	/** The projects in the order the Work section shows them: needs you first, then done, then drafts, then what is still running; each keeps its order within. */
	const shownProjects = $derived.by(() => {
		const rank: Record<ProjectGroup, number> = { needs_you: 0, review: 1, drafts: 2, running: 3 };
		return session.containers.map((container) => ({ container, rank: rank[projectGroup(container)] })).sort((a, b) => a.rank - b.rank).map((entry) => entry.container);
	});
	/** Every doc, prototype, project and investigation of the workspace, across boards. Boards not on screen are listed from the server. */
	const sections = $derived.by(() => {
		const all = sheets?.boards ?? [];
		const first = all[0]?.id ?? "";
		const docs: NavBoardDoc[] = [];
		const prototypes: NavBoardDoc[] = [];
		const research: NavBoardDoc[] = [];
		const canvases: NavBoardDoc[] = [];
		for (const board of all) {
			const tabs = sheets!.tabsOf(board.id);
			const isOpen = openBoard?.id === board.id;
			const tab = tabs.find((sheet) => sheet.id === lastTab[board.id]) ?? tabs[0];
			// An investigation answers in a doc of its board (one from before, on a tab of its own).
			for (const sheet of sheets!.investigationsOn(board.id)) {
				const item = investigationOf(sheet, sheets);
				if (item) research.push({ id: item.sheetId, title: item.title, href: investigationHref(base, item, sheets), icon: "search", kind: "research", current: place === "board" && (item.docId ? !!screen && screen.board.docId === item.docId : session.sheetId === item.sheetId), running: item.state === "running", note: asking("research", item.sheetId), card: { kind: "Investigation", title: item.title, text: item.error ?? undefined, facts: [{ label: "State", value: item.state === "running" ? "Investigating" : item.state === "failed" ? "Failed" : "Finished" }, ...(item.blocksPosted !== null ? [{ label: "Findings", value: String(item.blocksPosted) }] : [])] }, menu: true, board: board.id });
			}
			for (const sheet of sheets!.canvasesOf(board.id)) sheet.id && canvases.push({ id: sheet.id, title: sheet.name || "Canvas", href: tabHref(base, sheet.id), icon: "grid", kind: "canvas", current: place === "board" && session.sheetId === sheet.id, note: asking("canvas", sheet.id), card: { kind: "Canvas", title: sheet.name || "Canvas", links: [{ label: "Open canvas", href: tabHref(base, sheet.id) }] }, menu: true, board: board.id });
			const held = sheets!.boardItems.find((items) => items.boardId === board.id);
			const kept = lastLive[board.id];
			const boardDocs = isOpen && openDocs ? openDocs.docs : kept && !screen ? kept.docs : held?.docs.map((doc): NavBoardDoc => ({ id: doc.id, title: doc.title, href: boardHref(base, tab?.id ?? null, { doc: doc.id }), icon: "file-text", untitled: doc.untitled, archived: doc.archived, menu: true }));
			const boardPrototypes = isOpen && openPrototypes ? openPrototypes : kept && !screen ? kept.prototypes : held?.prototypes.map((row): NavBoardDoc => ({ id: row.id, title: row.title, href: prototypeHref(base, board.id, row.id), icon: "monitor", kind: "prototype", archived: row.archived, menu: true }));
			const docInfo = new Map((held?.docs ?? []).map((doc) => [doc.id, doc]));
			const prototypeInfo = new Map((held?.prototypes ?? []).map((row) => [row.id, row]));
			for (const doc of boardDocs ?? []) {
				const info = docInfo.get(doc.id);
				const edited = info?.createdAt ? relativeTime(info.createdAt) : "";
				docs.push({ ...doc, board: board.id, note: doc.note ?? asking("doc", doc.id), card: { kind: "Doc", title: doc.title, text: info?.excerpt || undefined, facts: edited ? [{ label: "Created", value: edited }] : [] } });
			}
			for (const row of boardPrototypes ?? []) {
				const info = prototypeInfo.get(row.id);
				prototypes.push({ ...row, board: board.id, note: row.note ?? asking("prototype", row.id), card: { kind: "Prototype", title: row.title, image: info?.image ?? undefined, facts: info ? [{ label: "Round", value: String(info.round) }] : [] } });
			}
		}
		// Needs you first, then done, then drafts, then what is still running; each keeps its order within.
		const projects = shownProjects.map((container) => ({ ...projectRow(session, container, openProject?.id === container.id), selected: selection.has(container.id), board: first }));
		// What is still working goes last; the rest keeps its order.
		const idle = <T extends { running?: boolean }>(list: T[]): T[] => [...list.filter((row) => !row.running), ...list.filter((row) => row.running)];
		return { docs, prototypes: idle(prototypes), projects, research: idle(research), canvases };
	});
	/** The person's pins as rows: each resolved against what the sidebar lists; a pin whose target is gone is left out. */
	const pinnedRows = $derived.by<NavBoardDoc[]>(() => {
		const { docs, prototypes, projects, research } = sections;
		const first = (sheets?.boards ?? [])[0]?.id ?? "";
		const rows: NavBoardDoc[] = [];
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
				rows.push({ id: `file:${pin.path}`, title: pin.label || pin.path.split("/").pop() || pin.path, href: `${base}/files`, icon: "file", kind: "file", pinned: true, menu: true, board: first, ref: refOfPin(pin) });
			} else if (pin.kind === "block") {
				const board = pin.boardId ?? first;
				if (sheets?.tabsOf(board).length) rows.push({ id: `block:${pin.id}`, title: pin.label || "Block", href: tabHref(base, pin.sheetId ?? sheets.tabsOf(board)[0]?.id ?? null), icon: "square-dashed", kind: "block", pinned: true, menu: true, board, ref: refOfPin(pin) });
			}
		}
		// Blocks pinned on a board (the agent's context pins) are listed here too, so there is one list of what is pinned.
		const seen = new Set(rows.map((row) => row.id.split("@")[0]));
		for (const { block, title, sheet, board } of session.pinnedIndex.all.entries) {
			if (block.type === "repo") {
				const row = repoRows.find((item) => item.id === block.repoId);
				if (row && !seen.has(row.id)) {
					seen.add(row.id);
					rows.push({ ...row, pinned: true });
				}
				continue;
			}
			const id = `block:${block.id}`;
			if (seen.has(id)) continue;
			seen.add(id);
			rows.push({ id, title, href: tabHref(base, sheet.id), icon: "square-dashed", kind: "block", pinned: true, menu: true, board: board?.id ?? first, ref: { kind: "block", id: block.id, label: title, sheetId: sheet.id, boardId: board?.id ?? null, blockType: block.type } });
		}
		return rows;
	});
	/** The repositories connected to the workspace, as rows: draggable like any row, onto Pinned, a doc, a project or the composer. */
	const repoRows = $derived.by<NavBoardDoc[]>(() => {
		const first = (sheets?.boards ?? [])[0]?.id ?? "";
		return sources.repos.map(({ repo }) => {
			const name = repo.fullName.split("/").pop() ?? repo.fullName;
			return { id: repo.id, title: name, href: `${base}/repos/${encodeURIComponent(repo.slug)}`, icon: "repo" as const, kind: "repo" as const, menu: true, board: first, ref: { kind: "repo" as const, id: repo.id, repoId: repo.id, label: name }, card: { kind: "Repository", title: repo.fullName, facts: [{ label: "Default branch", value: repo.defaultBranch ?? "main" }], links: [{ label: "Browse files", href: `${base}/repos/${encodeURIComponent(repo.slug)}` }] } };
		});
	});
	const pinnedKeys = $derived(new Set(session.pins.list.filter((pin) => !pin.ref).map(pinKey)));
	const boardPinnedRepos = $derived(new Set(session.pinnedIndex.all.entries.flatMap(({ block }) => (block.type === "repo" ? [block.repoId] : []))));
	const pinnedRepos = $derived(repoRows.map((row) => (pinnedKeys.has(`repo:${row.id}`) || boardPinnedRepos.has(row.id) ? { ...row, pinned: true } : row)));
	/** A row of a section with its pin icon when pinned. */
	const mark = (list: NavBoardDoc[], kind: "doc" | "prototype" | "project" | "research") => list.map((item) => (pinnedKeys.has(`${kind}:${item.id}`) ? { ...item, pinned: true } : item));
	/** The workspace's goals, the one on screen highlighted (`/g/<goal>`). */
	const goalRows = $derived.by<NavBoardDoc[]>(() => {
		const path = page.url.pathname;
		const open = path.startsWith(`${base}/g/`) ? decodeURIComponent(path.slice(base.length + 3).split("/")[0] ?? "") : null;
		return (session.goals?.items ?? []).map((goal) => goalRow(base, goal, goal.id === open || goal.slug === open));
	});
	const goalIds = $derived(new Set(goalRows.map((row) => row.id)));
	const kinds = $derived.by<NavKindSection[]>(() => {
		const { docs, prototypes, projects, canvases } = sections;
		/** "+" starts the composer in the mode of the kind. */
		const start = (mode: WorkMode) => () => {
			session.work?.start({ mode });
			if (variant !== "beside") ontoggle(false);
		};
		const add = canEdit && !!session.work;
		const addDoc = openDocs?.onadddoc ?? (canEdit && sheets?.firstBoard ? () => void newDocOnFirstBoard(session, base) : undefined);
		const fold = (id: NavKindSection["id"]) => tree.folded(id);
		return tree.sorted<NavKindSection>([
			{ id: "pinned", label: "Pinned", items: pinnedRows, folded: fold("pinned") },
			{ id: "goals", label: "Goals", items: goalRows, folded: fold("goals"), addLabel: "Set a goal", onadd: add ? start("goal") : undefined },
			{ id: "docs", label: "Docs", href: `${base}/docs`, current: place === "docs", items: mark(docs, "doc"), folded: fold("docs"), addLabel: "New doc", onadd: addDoc ? () => (addDoc(), variant !== "beside" && ontoggle(false)) : undefined },
			{ id: "prototypes", label: "Prototypes", href: `${base}/prototypes`, current: place === "prototypes", items: mark(prototypes, "prototype"), folded: fold("prototypes"), addLabel: "New prototype", onadd: add ? start("prototype") : undefined },
			{ id: "projects", label: "Work", href: `${base}/projects`, current: place === "projects", items: mark(projects, "project"), folded: fold("projects"), addLabel: "New work", onadd: add ? start("work") : undefined, footer: picked.length ? selectionBar : undefined },
			{ id: "repos", label: "Repositories", href: `${base}/repos`, current: place === "repos", items: pinnedRepos, folded: fold("repos") },
			{ id: "canvases", label: "Canvases", href: `${base}/canvases`, current: place === "canvases", items: canvases, folded: fold("canvases"), addLabel: "New canvas", onadd: canEdit && openBoard ? newCanvas : undefined },
		]).filter((section) => !tree.isHidden(section.id));
	});
	/** "+" on Canvases: a new canvas on the open board, opened at once. */
	async function newCanvas() {
		const board = openBoard;
		if (!board || !sheets) return;
		try {
			const made = await sheets.create("Canvas", board.id, "canvas");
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
		const { docs, prototypes, projects, research, canvases } = sections;
		const lists = { docs, prototypes, projects, research, canvases } as const;
		let found: [NavKindSection["id"], string] | null = null;
		for (const kind of ["docs", "prototypes", "projects", "research", "canvases"] as const) {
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
			if (row) untrack(() => recordVisit({ kind, id: row.id, workspace: workspace.id, board: kind === "project" ? undefined : row.board, title: row.title }));
		}
	});
	// ── Several projects at once: the merge queue ───────────────────────
	// ⌘/Ctrl-click toggles a project, Shift-click selects the rows between; a bar under the list queues the Done ones.
	const store = $derived(session.containerState);
	const selection = new ProjectSelection();
	/** In the order of the rows on screen, which a Shift-click range follows. */
	const projectIds = $derived(shownProjects.map((container) => container.id));
	$effect(() => selection.prune(projectIds));
	const picked = $derived(selection.ordered(projectIds).map((id) => session.containers.find((container) => container.id === id)!));
	/** Done projects not in the queue yet (a failed one is retried). */
	const queueable = (container: ContainerDto) => container.status === "done" && (!container.mergeQueue || container.mergeQueue.state === "failed");
	const pickedDone = $derived(picked.filter(queueable));
	let queueing = $state.raw<{ items: ContainerDto[]; skipped: number } | null>(null);

	function selectProject(item: NavBoardDoc, event: MouseEvent) {
		const open = openProject?.id ?? null;
		if (event.shiftKey && !(event.metaKey || event.ctrlKey)) selection.range(projectIds, item.id, open);
		else selection.toggle(item.id, projectIds, open);
	}
	function askQueue() {
		if (pickedDone.length === 0) session.toast("Only Done projects can be queued for merge.", "error");
		else queueing = { items: pickedDone, skipped: picked.length - pickedDone.length };
	}
	async function queue(options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }) {
		if (!store || !queueing) return;
		const list = queueing.items;
		const skipped = await store.enqueueMerge(
			list.map((container) => container.id),
			options,
		);
		queueing = null;
		if (!skipped) return session.toast(store.error ?? "The projects could not be queued.", "error");
		selection.clear();
		const queued = list.length - skipped.length;
		const left = skipped.length ? `. ${skipped.length} not queued: ${skipped[0]!.reason}` : "";
		session.toast(queued === 1 ? `Queued "${list.find((item) => !skipped.some((s) => s.containerId === item.id))?.title}" for merge${left}` : `Queued ${queued} projects for merge${left}`, queued ? undefined : "error");
	}

	/** What a row's ⋯ menu and a drag do with it. */
	const items = $derived(new NavItemActions(session, base, navigate));
	registerNavDropTargets((kind, targetId, item) => items.attach({ kind: kind as "doc" | "project", id: targetId, label: item.label }, refFieldsOfItem(item) as WorkRef));

	// ── On this tab: a canvas tab's blocks ──────────────────────────────
	const tab = $derived(place === "board" && !screen ? session.openTab : null);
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
	selectable={["project"]}
	onitemselect={selectProject}
	onitemrename={(board, item, title) => items.rename(board, item, title)}
	onitemdrag={(board, item, event) => (goalIds.has(item.id) ? event.preventDefault() : items.drag(board, item, event))}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void items.attach(items.ref(target.board ?? "", target), ref) : undefined}
	attachable={(target) => !!dropTargetOf(target.kind ?? "")}
	onholdopen={(target) => {
		// Held over a row for a moment: its page opens and the drag goes on there (a doc takes it at the pointer).
		if (dropTargetOf(target.kind ?? "") && target.href) void navigate(target.href);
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
	{@const notDone = picked.length - picked.filter((container) => container.status === "done").length}
	<div class="sticky bottom-2 z-10 mx-1 mt-1 flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay" data-selection-bar={picked.length}>
		<div class="flex items-center gap-2">
			<span class="min-w-0 flex-1 truncate text-small text-fg">{picked.length} selected</span>
			<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover" data-selection-clear onclick={() => selection.clear()}>Clear</button>
		</div>
		{#if notDone > 0}
			<span class="text-small text-fg-muted" data-selection-note>{notDone === picked.length ? "None of them is done: only Done projects can be queued." : `${notDone} ${notDone === 1 ? "is" : "are"} not done and ${notDone === 1 ? "is" : "are"} left out.`}</span>
		{/if}
		{#if canEdit}
			<button type="button" class="h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body font-medium text-fg hover:bg-surface-hover disabled:opacity-60" disabled={pickedDone.length === 0 || !!store?.busy?.startsWith("queue:")} data-queue-selected onclick={askQueue}>Queue {pickedDone.length || ""} for merge</button>
		{/if}
	</div>
{/snippet}

{#if queueing}
	<QueueMergeDialog
		titles={queueing.items.map((container) => container.title)}
		skipped={queueing.skipped}
		waitForChecks={!!workspace.mergeQueueWaitForChecks}
		busy={!!store?.busy?.startsWith("queue:")}
		onconfirm={(options) => void queue(options)}
		oncancel={() => (queueing = null)}
		onsettings={() => {
			queueing = null;
			void openSettings("general");
		}}
	/>
{/if}

{#if customizing}
	<SidebarCustomizeDialog items={customizable} ontoggle={(id, hidden) => tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => tree.move(ids, id, by)} onreset={() => (tree.showAll(), tree.resetOrder())} onclose={() => (customizing = false)} />
{/if}

{#snippet itemMenu({ board, item, anchor, onclose, rename }: NavItemMenuArgs)}
	{@const model = items.menu(board.id, item, rename)}
	<NavItemMenu {anchor} title={item.title} icon={item.icon} {onclose} {...model} />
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
