<script lang="ts">
	/*
	 * The one sidebar of a workspace, the same tree on every page: Home and Files (the Files panel beside the
	 * sidebar; a page of its own in a drawer), its boards (each unfolding to Docs, Prototypes, Projects and Research,
	 * every row with a ⋯ menu and draggable into the work composer), then Monitors, Insights, Apps and Feedback, and at
	 * the foot Repositories, People, Settings and the runner's state. The Projects and Pinned pages are reached from the
	 * palette and the project rows. On a canvas tab the tab's blocks follow as a tree ("On this tab"). Collapsed it is
	 * a rail of icons. It sits beside the page on every page, so going somewhere never moves it; a narrow window and a
	 * phone have it as a drawer.
	 */
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { untrack } from "svelte";
	import { ConfirmDialog, ListRow, NavItemMenu, WorkspaceNav, type ListItem, type NavBoard, type NavBoardDoc, type NavFootRow, type NavItemMenuArgs, type NavPlace, type StatusTone } from "@yard/shared/ui";
	import { boardDocsProps } from "#lib/board/nav-props.svelte.ts";
	import { boardHref } from "#lib/board/screen.svelte.ts";
	import { outlineItems } from "#lib/canvas/list-rows.ts";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { BoardAccessState } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { investigationOf } from "./investigations.ts";
	import BoardAccessDialog from "./BoardAccessDialog.svelte";
	import { boardGroups, NavItemActions, projectRow, projectsOf, prototypeRows } from "./nav-items.svelte.ts";
	import type { NavTree } from "./nav-tree.svelte.ts";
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

	/** The navigation a click in the sidebar started, until it has landed. */
	let going: Promise<unknown> | null = null;
	/** Going somewhere from a drawer closes it. */
	function navigate(href: string): Promise<unknown> {
		const started = goto(href).catch(() => {});
		going = started;
		void started.then(() => going === started && (going = null));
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
	const lower = $derived<NavPlace[]>([
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, current: place === "monitors", count: monitors?.count, note: monitors?.note },
		{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
		{ id: "apps", label: "Apps", icon: "globe", href: `${base}/apps`, current: place === "apps", note: apps ? { label: `${apps} running`, tone: "neutral" } : undefined },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: `${base}/feedback`, current: place === "feedback" },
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
	/** The open project's board unfolds to it. */
	const openProject = $derived(place === "project" ? session.openContainerDto : null);
	$effect(() => {
		const project = openProject;
		const board = project && sheets ? (sheets.boards.find((b) => projectsOf(session, b.id).some((c) => c.id === project.id))?.id ?? null) : null;
		untrack(() => tree.reveal(project?.slug ?? null, board));
	});
	const boards = $derived<NavBoard[]>(
		(sheets?.boards ?? []).map((board) => {
			const tabs = sheets!.tabsOf(board.id);
			const remembered = lastTab[board.id];
			const tab = tabs.find((sheet) => sheet.id === remembered) ?? tabs[0];
			const manage = canEdit && board.canManage;
			const isOpen = openBoard?.id === board.id;
			// An investigation is a tab of its board: a row under Research, and the board's count is of its other tabs.
			const research = tabs.flatMap((sheet): NavBoardDoc[] => {
				const item = investigationOf(sheet, sheets);
				return item ? [{ id: item.sheetId, title: item.title, href: tabHref(base, item.sheetId), icon: "search", kind: "research", current: place === "board" && session.sheetId === item.sheetId, running: item.state === "running", menu: true }] : [];
			});
			// Its docs and prototypes: from the board on screen; else as they were when it was last open here.
			const known = tree.known[board.id];
			const docs = isOpen && openDocs ? openDocs.docs : known?.docs.map((doc) => ({ ...doc, current: false, href: boardHref(base, tabs[0]?.id ?? null, { doc: doc.id }) }));
			const prototypes = isOpen && openPrototypes ? openPrototypes : known?.prototypes.map((row) => ({ ...row, current: false }));
			const projects = projectsOf(session, board.id).map((container) => projectRow(session, container, openProject?.id === container.id));
			return {
				id: board.id,
				name: board.name,
				icon: board.icon ?? undefined,
				href: tabHref(base, tab?.id ?? null),
				current: isOpen && !research.some((row) => row.current) && !docs?.some((doc) => doc.current) && !prototypes?.some((row) => row.current),
				tabs: tabs.length - research.length,
				canEdit: manage,
				canDelete: manage && !board.first,
				restricted: board.access === "restricted",
				canAccess: !board.first && (manage || board.access === "restricted"),
				expanded: tree.expanded(board.id),
				groups: boardGroups({ docs, prototypes, projects, research }, (group) => tree.groupFolded(board.id, group)),
				onadddoc: isOpen ? openDocs?.onadddoc && (() => (openDocs.onadddoc!(), variant !== "beside" && ontoggle(false))) : undefined,
			};
		}),
	);
	/** What a row's ⋯ menu and a drag do with it. */
	const items = $derived(new NavItemActions(session, base, navigate));
	let renamingBoard = $state<string | null>(null);
	let creatingBoard = $state(false);
	let deletingBoard = $state.raw<{ id: string; name: string; tabs: number } | null>(null);
	let deleteBusy = $state(false);
	let access = $state.raw<BoardAccessState | null>(null);

	function openAccess(id: string) {
		if (!sheets) return;
		const state = new BoardAccessState(sheets, id);
		void state.load();
		access = state;
	}

	async function addBoard() {
		if (!sheets || creatingBoard) return;
		creatingBoard = true;
		try {
			const { board, sheet } = await sheets.createBoard(`Board ${sheets.boards.length + 1}`);
			await goto(tabHref(base, sheet.id));
			// Named like a new file: the name is selected to be typed over.
			renamingBoard = board.id;
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			creatingBoard = false;
		}
	}

	/**
	 * A double-click on a board's name: its first click opens the board, and a navigation that lands takes the focus
	 * from whatever has it, which would end the renaming at once. The name is typed once the board is there.
	 */
	async function startRename(id: string) {
		await going;
		renamingBoard = id;
	}

	async function renameBoard(id: string, name: string | null) {
		renamingBoard = null;
		const board = sheets?.boards.find((b) => b.id === id);
		if (!board || !name || name === board.name) return;
		await sheets!.renameBoard(id, name).catch((err) => session.toast(errorText(err), "error"));
	}

	async function removeBoard() {
		const doomed = deletingBoard;
		if (!doomed || !sheets) return;
		deleteBusy = true;
		try {
			// Its tab is on screen: the first board takes over before it goes.
			if (openBoard?.id === doomed.id) await goto(base);
			await sheets.removeBoard(doomed.id);
			session.toast(`Deleted "${doomed.name}". Its blocks are kept in the workspace history.`);
			deletingBoard = null;
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			deleteBusy = false;
		}
	}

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
	{boards}
	{lower}
	{foot}
	onfoot={footRow}
	{runner}
	folded={tree.sections}
	onfold={(section) => tree.fold(section)}
	onaddboard={canEdit && sheets?.loaded ? () => void addBoard() : undefined}
	{renamingBoard}
	onboardrenamestart={(id) => void startRename(id)}
	onboardrename={(id, name) => void renameBoard(id, name)}
	onboardicon={(id, icon) => void sheets?.setBoardIcon(id, icon).catch((err) => session.toast(errorText(err), "error"))}
	onboardmove={(id, by) => void sheets?.moveBoard(id, by).catch((err) => session.toast(errorText(err), "error"))}
	onboardaccess={openAccess}
	onboarddelete={(id) => {
		const board = sheets?.boards.find((b) => b.id === id);
		if (board) deletingBoard = { id, name: board.name, tabs: sheets!.tabsOf(id).length };
	}}
	onboardexpand={(id) => tree.toggleBoard(id)}
	ongroupfold={(board, group) => tree.foldGroup(board, group)}
	{itemMenu}
	onitemrename={(board, item, title) => items.rename(board, item, title)}
	onitemdrag={(board, item, event) => items.drag(board, item, event)}
	onnavigate={(href) => void navigate(href)}
	{ontoggle}
	{width}
	{resize}
	{toggleKeys}
	{header}
	outline={tab ? outlineSection : undefined}
	{outlineCount}
/>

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

{#if access}
	<BoardAccessDialog {access} onclose={() => (access = null)} />
{/if}

{#if deletingBoard}
	<ConfirmDialog
		title={`Delete "${deletingBoard.name}"?`}
		body={`It goes for everyone, with its ${deletingBoard.tabs === 1 ? "tab" : `${deletingBoard.tabs} tabs`} and their blocks. Blocks of it shown on other boards turn into "Removed" placeholders there. Its files stay in the workspace history.`}
		confirmLabel="Delete board"
		tone="danger"
		busy={deleteBusy}
		onconfirm={() => void removeBoard()}
		oncancel={() => (deletingBoard = null)}
	/>
{/if}
