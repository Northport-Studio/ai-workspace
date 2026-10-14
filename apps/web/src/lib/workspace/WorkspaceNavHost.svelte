<script lang="ts">
	/*
	 * The one sidebar of a workspace, the same tree on every page: Home and Files (the Files panel beside the
	 * sidebar; a page of its own in a drawer), then Monitors, Insights, Apps and Feedback, then Docs, Prototypes,
	 * Projects and Research as sections of their own, each listing every item of the workspace across boards (every
	 * row with a ⋯ menu and draggable into the work composer, each section with a "+" that starts the composer in its
	 * mode), and at the foot Repositories, People, Settings and the runner's state. Boards are not in the sidebar: a
	 * board is reached from an item's own link. On a canvas tab the tab's blocks follow as a tree ("On this tab").
	 * Collapsed it is a rail of icons. It sits beside the page on every page, so going somewhere never moves it; a
	 * narrow window and a phone have it as a drawer.
	 */

	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { untrack } from "svelte";
	import { ListRow, NavItemMenu, SidebarCustomizeDialog, WorkspaceNav, type SidebarCustomizeItem, type ListItem, type NavBoardDoc, type NavFootRow, type NavKindSection, type WorkMode, type NavItemMenuArgs, type NavPlace, type StatusTone } from "@yard/shared/ui";
	import { boardDocsProps } from "#lib/board/nav-props.svelte.ts";
	import { boardHref } from "#lib/board/screen.svelte.ts";
	import { outlineItems } from "#lib/canvas/list-rows.ts";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { pinKey, refOfPin } from "#lib/state/pins.ts";
	import { investigationOf } from "./investigations.ts";
	import { NavItemActions, projectRow, prototypeHref, prototypeRows } from "./nav-items.svelte.ts";
	import type { NavItemId, NavTree } from "./nav-tree.svelte.ts";
	import { projectGroup, type ProjectGroup } from "./project-groups.ts";
	import { tabHref, type WorkspacePlace } from "./places.ts";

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

	/** Going somewhere from a drawer closes it. */
	function navigate(href: string): Promise<unknown> {
		const started = goto(href).catch(() => {});
		if (variant !== "beside") ontoggle(false);
		return started;
	}

	// ── Places ──────────────────────────────────────────────────────────
	// Beside the page, Files is the panel beside the sidebar; a drawer has no room for it and goes to the Files page.
	const layout = $derived(session.layout);
	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: `${base}/home`, current: place === "home" || place === "start" },
		variant === "beside" ? { id: "files", label: "Files", icon: "folder", href: `${base}/files`, current: layout.filesOpen, onselect: () => layout.toggleFiles() } : { id: "files", label: "Files", icon: "folder", href: `${base}/files`, current: place === "files" },
	]);
	const lowerAll = $derived<NavPlace[]>([
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, current: place === "monitors", count: monitors?.count, note: monitors?.note },
		{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
		{ id: "apps", label: "Apps", icon: "globe", href: `${base}/apps`, current: place === "apps", note: apps ? { label: `${apps} running`, tone: "neutral" } : undefined },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: `${base}/feedback`, current: place === "feedback" },
	]);
	/** What the person hid is not listed; the pages still open by address. */
	const lower = $derived(lowerAll.filter((place) => !tree.isHidden(place.id as NavItemId)));
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>([
		...lowerAll.map((place) => ({ id: place.id, label: place.label, icon: place.icon, group: "places" as const, hidden: tree.isHidden(place.id as NavItemId) })),
		...(["pinned", "docs", "prototypes", "projects", "research"] as const).map((id) => ({ id, label: { pinned: "Pinned", docs: "Docs", prototypes: "Prototypes", projects: "Projects", research: "Research" }[id], icon: { pinned: "pin", docs: "file-text", prototypes: "square-dashed", projects: "folder", research: "search" }[id] as SidebarCustomizeItem["icon"], group: "content" as const, hidden: tree.isHidden(id) })),
	]);
	const foot = $derived<NavFootRow[]>([
		{ id: "repositories", label: "Repositories", icon: "repo", count: workspace.repoCount || undefined },
		{ id: "people", label: "People", icon: "users", count: people || undefined },
		{ id: "settings", label: "Settings", icon: "gear" },
	]);
	function footRow(id: string) {
		if (variant !== "beside") ontoggle(false);
		if (id === "people") onpeople();
		else void openSettings(id === "repositories" ? "repositories" : "general");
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
	$effect(() => {
		const board = openBoard;
		const docs = openDocs?.docs;
		const prototypes = openPrototypes;
		if (board && docs && prototypes) untrack(() => tree.remember(board.id, docs, prototypes));
	});
	/** The open project, on its own page. */
	const openProject = $derived(place === "project" ? session.openContainerDto : null);
	/** Every doc, prototype, project and piece of research of the workspace, across boards. A board not seen open lists what it did when last seen. */
	const sections = $derived.by(() => {
		const all = sheets?.boards ?? [];
		const first = all[0]?.id ?? "";
		const docs: NavBoardDoc[] = [];
		const prototypes: NavBoardDoc[] = [];
		const research: NavBoardDoc[] = [];
		const pending: { id: string; name: string; href: string }[] = [];
		for (const board of all) {
			const tabs = sheets!.tabsOf(board.id);
			const isOpen = openBoard?.id === board.id;
			const tab = tabs.find((sheet) => sheet.id === lastTab[board.id]) ?? tabs[0];
			// An investigation is a tab of its board.
			for (const sheet of tabs) {
				const item = investigationOf(sheet, sheets);
				if (item) research.push({ id: item.sheetId, title: item.title, href: tabHref(base, item.sheetId), icon: "search", kind: "research", current: place === "board" && session.sheetId === item.sheetId, running: item.state === "running", menu: true, board: board.id });
			}
			const known = tree.known[board.id];
			const boardDocs = isOpen && openDocs ? openDocs.docs : known?.docs.map((doc) => ({ ...doc, current: false, href: boardHref(base, tab?.id ?? null, { doc: doc.id }) }));
			const boardPrototypes = isOpen && openPrototypes ? openPrototypes : known?.prototypes.map((row) => ({ ...row, current: false, href: prototypeHref(base, board.id, row.id) }));
			if (!boardDocs && !boardPrototypes) pending.push({ id: board.id, name: board.name, href: tabHref(base, tab?.id ?? null) });
			for (const doc of boardDocs ?? []) docs.push({ ...doc, board: board.id });
			for (const row of boardPrototypes ?? []) prototypes.push({ ...row, board: board.id });
		}
		// Needs you first, then done, then drafts, then what is still running; each keeps its order within.
		const rank: Record<ProjectGroup, number> = { needs_you: 0, review: 1, drafts: 2, running: 3 };
		const projects = session.containers
			.map((container) => ({ row: { ...projectRow(session, container, openProject?.id === container.id), board: first }, rank: rank[projectGroup(container)] }))
			.sort((a, b) => a.rank - b.rank)
			.map((entry) => entry.row);
		// What is still working goes last; the rest keeps its order.
		const idle = <T extends { running?: boolean }>(list: T[]): T[] => [...list.filter((row) => !row.running), ...list.filter((row) => row.running)];
		return { docs, prototypes: idle(prototypes), projects, research: idle(research), pending };
	});
	/** The person's pins as rows: each resolved against what the sidebar lists; a pin whose target is gone is left out. */
	const pinnedRows = $derived.by<NavBoardDoc[]>(() => {
		const { docs, prototypes, projects, research } = sections;
		const first = (sheets?.boards ?? [])[0]?.id ?? "";
		const rows: NavBoardDoc[] = [];
		for (const pin of session.pins.list) {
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
		return rows;
	});
	const pinnedKeys = $derived(new Set(session.pins.list.map(pinKey)));
	/** A row of a section with its pin icon when pinned. */
	const mark = (list: NavBoardDoc[], kind: "doc" | "prototype" | "project" | "research") => list.map((item) => (pinnedKeys.has(`${kind}:${item.id}`) ? { ...item, pinned: true } : item));
	const kinds = $derived.by<NavKindSection[]>(() => {
		const { docs, prototypes, projects, research, pending } = sections;
		/** "+" starts the composer in the mode of the kind. */
		const start = (mode: WorkMode) => () => {
			session.work?.start({ mode });
			if (variant !== "beside") ontoggle(false);
		};
		const add = canEdit && !!session.work;
		const addDoc = openDocs?.onadddoc;
		const fold = (id: NavKindSection["id"]) => tree.folded(id);
		return ([
			{ id: "pinned", label: "Pinned", items: pinnedRows, folded: fold("pinned") },
			{ id: "docs", label: "Docs", items: mark(docs, "doc"), pending, folded: fold("docs"), addLabel: "New doc", onadd: addDoc ? () => (addDoc(), variant !== "beside" && ontoggle(false)) : undefined },
			{ id: "prototypes", label: "Prototypes", items: mark(prototypes, "prototype"), pending, folded: fold("prototypes"), addLabel: "New prototype", onadd: add ? start("prototype") : undefined },
			{ id: "projects", label: "Projects", items: mark(projects, "project"), folded: fold("projects"), addLabel: "New project", onadd: add ? start("work") : undefined },
			{ id: "research", label: "Research", items: mark(research, "research"), folded: fold("research"), addLabel: "New research", onadd: add ? start("investigate") : undefined },
		] satisfies NavKindSection[]).filter((section) => !tree.isHidden(section.id));
	});
	/** The open doc, prototype, project or research: its section unfolds, once. */
	$effect(() => {
		const { docs, prototypes, projects, research } = sections;
		const lists = { docs, prototypes, projects, research } as const;
		let found: [NavKindSection["id"], string] | null = null;
		for (const kind of ["docs", "prototypes", "projects", "research"] as const) {
			const row = lists[kind].find((item) => item.current);
			if (row) (found = [kind, row.id]);
		}
		untrack(() => tree.reveal(found?.[0] ?? null, found?.[1] ?? null));
	});
	/** What a row's ⋯ menu and a drag do with it. */
	const items = $derived(new NavItemActions(session, base, navigate));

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
	onitemrename={(board, item, title) => items.rename(board, item, title)}
	onitemdrag={(board, item, event) => items.drag(board, item, event)}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void items.attach(items.ref(target.board ?? "", target), ref) : undefined}
	attachable={(target) => target.kind === "doc" || target.kind === "project"}
	onnavigate={(href) => void navigate(href)}
	{ontoggle}
	{width}
	{resize}
	{toggleKeys}
	{header}
	outline={tab ? outlineSection : undefined}
	{outlineCount}
/>

{#if customizing}
	<SidebarCustomizeDialog items={customizable} ontoggle={(id, hidden) => tree.setHidden(id as NavItemId, hidden)} onreset={() => tree.showAll()} onclose={() => (customizing = false)} />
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
