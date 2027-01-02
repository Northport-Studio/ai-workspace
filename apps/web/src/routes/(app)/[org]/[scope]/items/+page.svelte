<script lang="ts">
	/*
	 * Items (W6, W8, W9): `/[org]/[scope]/items` lists the scope's items in status groups, or as a board
	 * (`?layout=board`), under a view (`?view=mine|active|planned`, the places' views) and a filter. The sidebar has the
	 * views; the page's head only switches List and Board (a phone has no sidebar: its Views sheet has them). A row opens the
	 * item beside the list (`?item=KEY-n`, the split detail); ⇧↵ or Open full page goes to `items/KEY-n`. The page makes
	 * the systems (`#lib/items/*.svelte.ts` on `items-api.ts`) and hands them to the views.
	 * The `all` scope (W21) draws every project's items with `AllItems` (its state from `cross/all-items.svelte.ts`);
	 * a sidebar view there becomes its filter. In a project, `?view=cycles` is the builtin Cycles view (W23,
	 * `CyclesView`), and Import (from the Cycles bar or the ⋯ menu) opens `ImportDialog`.
	 * `?new=1` (⌘K Add an item…, W24) opens the quick add and leaves the address.
	 * `?view=ready` (W22, in a project and in `all`) is Ready to ship (`ReadyToShipView`, with the merge queue of
	 * `#lib/runs`), and over it the open conflicts of the scope's items (W15, `ConflictsView` over
	 * `views/conflicts.svelte.ts`), as they stop work from shipping. ⋯ opens `?view=projects`, the work table (`ItemsTable`
	 * over `views/projects.svelte.ts`), and `?view=conflicts`, the conflicts alone.
	 */
	import { onDestroy, untrack } from "svelte";
	import { plural } from "@yard/shared";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { ItemSummary } from "@yard/shared/contract";
	import { agentName, BottomSheet, Button, EmptyState, Icon, IconButton, ItemsTable, Menu, MenuItem, PageShell, Resize, Segmented, StartWorkSheet, ViewsSheet } from "@yard/shared/ui";
	import ReadyToShipView from "#lib/items/views/ReadyToShipView.svelte";
	import ConflictsView from "#lib/items/views/ConflictsView.svelte";
	import { itemConflicts } from "#lib/items/views/conflicts.ts";
	import { ScopeConflicts } from "#lib/items/views/conflicts.svelte.ts";
	import { ProjectsWork } from "#lib/items/views/projects.svelte.ts";
	import { httpProjectsWork } from "#lib/items/views/views-api.ts";
	import { MergeQueues } from "#lib/runs/merge-queue.svelte.ts";
	import { httpMergeQueue } from "#lib/runs/merge-queue-api.ts";
	import { NEW_PARAM } from "#lib/commands/item-actions.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import ItemDetail from "#lib/items/ItemDetail.svelte";
	import { ItemDetailState } from "#lib/items/item-detail.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import ItemsBoard from "#lib/items/ItemsBoard.svelte";
	import ItemsList from "#lib/items/ItemsList.svelte";
	import { BoardState } from "#lib/items/board.svelte.ts";
	import { httpBoard } from "#lib/items/board-api.ts";
	import AllItems from "#lib/items/cross/AllItems.svelte";
	import CyclesView from "#lib/items/cross/CyclesView.svelte";
	import ImportDialog from "#lib/items/cross/ImportDialog.svelte";
	import { AllItemsState } from "#lib/items/cross/all-items.svelte.ts";
	import { httpAllItems, httpCycles, httpImport } from "#lib/items/cross/cross-api.ts";
	import { CyclesState } from "#lib/items/cross/cycles.svelte.ts";
	import { ImportState } from "#lib/items/cross/import.svelte.ts";
	import { itemHref, queryOf, viewOf, type ItemsView } from "#lib/items/format.ts";
	import { ItemPageState } from "#lib/items/item.svelte.ts";
	import { httpItemPage, httpItems, itemTools } from "#lib/items/items-api.ts";
	import { queueOrder, rowWork } from "#lib/items/row-work.ts";
	import { DetailWidth } from "#lib/items/detail-width.svelte.ts";
	import type { ItemMenuAct } from "#lib/items/item-menu.ts";
	import { getOpenPage } from "#lib/shell/panes/open-page.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import type { ItemTab } from "#lib/items/tabs.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { GROUP_BY, ItemsListState } from "#lib/items/items.svelte.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { appComposer } from "#lib/composer/composer-app.ts";
	import { ComposerState, composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks, composerModel } from "#lib/composer/sources.svelte.ts";
	import { ItemWork } from "#lib/items/item-work.svelte.ts";
	import { httpItemWork } from "#lib/items/work-api.ts";
	import { StartWorkState, agentSettingsHrefs, menuChoices } from "#lib/patterns/start-work.svelte.ts";
	import { httpStartWork } from "#lib/patterns/start-work-api.ts";
	import { StartWork } from "@yard/shared/ui";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { undo } from "#lib/undo/undo.svelte.ts";

	const org = getOrgState();
	const openInTab = getOpenPage();
	const panel = getPanelState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const toast = (text: string, tone: "default" | "error" = "default") => void toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const ready = $derived(!!org.org?.id && scopes.loaded && project !== undefined);

	const list = new ItemsListState(httpItems({ undo, toast }), () => ({ org: org.org?.id ?? null, project: project?.id ?? null }));
	const board = new BoardState(list, typeof localStorage === "undefined" ? null : localStorage, httpBoard);
	const detail = new ItemPageState(httpItemPage({ undo, toast }), itemTools(toast), (key) => setOpen(key));
	// The split detail has what the item's page has (W14): its conversation, plan, next step, outputs, canvas, mods.
	const detailView = new ItemDetailState(detail, {
		org: () => slug,
		scope: () => scope,
		projects: () => scopes.projects,
		people: () => org.members.map((m) => ({ id: m.userId, name: m.name })),
		ontab: (value) => detail.setTab(value),
		onmoved: (moved) => {
			// It left this project's list; in every project's board it is still here, by its new key.
			setOpen(project ? null : moved.key);
			void list.load();
		},
	});
	onDestroy(() => detailView.dispose());

	// The cross-project list (W21), the Cycles view (W23) and the import (W23).
	const all = new AllItemsState(() => org.org?.id ?? null, httpAllItems());
	const cycles = new CyclesState(() => project?.id ?? null, httpCycles());
	const importer = new ImportState(() => project?.id ?? null, httpImport(toast));

	/** The builtin views drawn by `CyclesView` in a project; in `all` they read as filters. */
	const CYCLE_VIEWS: readonly ItemsView[] = [{ id: "cycles", label: "Cycles", q: "", layout: "list" }];
	/** The work views (W22): the Projects table and Ready to ship, over the scope's projects (containers). */
	const WORK_VIEWS: readonly ItemsView[] = [
		{ id: "projects", label: "Work table", q: "", layout: "list" },
		{ id: "ready", label: "Ready to ship", q: "", layout: "list" },
		{ id: "conflicts", label: "Conflicts", q: "", layout: "list" },
	];
	const view = $derived(viewOf(page.url.searchParams.get("view"), [...CYCLE_VIEWS, ...WORK_VIEWS]));
	const workView = $derived<"projects" | "ready" | "conflicts" | null>(view.id === "projects" || view.id === "ready" || view.id === "conflicts" ? view.id : null);
	const layout = $derived<"list" | "board">((page.url.searchParams.get("layout") as "list" | "board" | null) ?? view.layout);
	// Every project's items are `AllItems`, or the board of every project's items (`?layout=board`).
	const isAll = $derived(ready && project === null && !workView && layout !== "board");
	const cycleView = $derived<"cycles" | null>(project && view.id === "cycles" ? view.id : null);
	const listing = $derived(ready && !isAll && !cycleView && !workView);
	const phone = $derived(viewport.phone);
	const openKey = $derived(page.url.searchParams.get("item"));
	const canCreate = $derived(!!project);
	const shown = $derived(cycleView ?? layout);
	const scopeName = $derived(project ? project.name : "this org");

	let filterInput = $state<HTMLInputElement | null>(null); // ui-state: the filter field, focused by /
	let renameRequest = $state(0); // ui-state: F2 on the split detail opens its title's edit
	let moreButton = $state<HTMLElement | null>(null); // ui-state: the ⋯ menu's anchor
	let moreOpen = $state(false); // ui-state: the ⋯ menu is open
	let importing = $state(false); // ui-state: the import dialog is open
	let folded = $state<string[]>([]); // ui-state: the Projects table's folded groups
	let groupButton = $state<HTMLElement | null>(null); // ui-state: the Group by menu's anchor
	let groupOpen = $state(false); // ui-state: the Group by menu is open
	let filterOpen = $state(false); // ui-state: the phone's filter sheet is open
	let newButton = $state<HTMLElement | null>(null); // ui-state: New item's project picker anchor (all projects)
	let newOpen = $state(false); // ui-state: the project picker is open
	let sheetRow = $state<ItemSummary | null>(null); // ui-state: the phone's Start work sheet is for this row
	let pageWidth = $state(0); // ui-state: measured size
	/** The open item's width beside the list. */
	const detailWidth = new DetailWidth();
	/** A tablet or a narrow window: the view switch is its icons, so the title and New item fit beside it. */
	const narrowBar = $derived(pageWidth > 0 && pageWidth < 900);

	// W22: the projects of the scope's projects (one, or every one in `all`) and their merge queues.
	const workProjects = $derived((project ? [project] : project === null ? scopes.projects : []).map((p) => ({ id: p.id, key: p.key ?? p.name, name: p.name })));
	const projectsWork = new ProjectsWork(httpProjectsWork(toast), () => ({ projects: workProjects }));
	const queues = new MergeQueues(httpMergeQueue(toast), () => ({ projects: workProjects }));
	$effect(() => {
		// The work views, and the list: its rows show what their agent does (W14).
		if (!ready || !(workView || listing)) return;
		void workProjects;
		untrack(() => void projectsWork.load());
		return untrack(() => projectsWork.follow());
	});
	/** Each row's agent: its container's step, progress, diff and the action it waits on. */
	const containers = $derived(new Map(projectsWork.all.map((c) => [c.id, c])));
	const queued = $derived(queueOrder(list.items));
	const containerOf = (item: ItemSummary) => (item.containerId ? (containers.get(item.containerId) ?? null) : null);
	const memberName = (id: string) => org.members.find((m) => m.userId === id)?.name ?? "Someone";
	$effect(() => {
		list.names = {
			agent: (item) => {
				const box = containerOf(item);
				return box?.agent.provider ? agentName(box.agent.provider) : null;
			},
			person: memberName,
		};
	});
	/** A row's action (Review, Answer, Approve…) opens its item on that tab. */
	function openOn(key: string, tab: ItemTab) {
		if (phone) {
			void goto(itemHref(slug, scope, key, tab));
			return;
		}
		if (openKey === key) detail.setTab(tab);
		else {
			setOpen(key);
			detail.setTab(tab);
		}
	}
	const groupLabel = $derived(GROUP_BY.find((g) => g.id === list.groupBy)?.label ?? "Agent state");
	$effect(() => {
		if (!ready || workView !== "ready") return;
		void workProjects;
		untrack(() => void queues.load());
		return untrack(() => queues.follow());
	});
	// W15: the open conflicts of the scope's projects; their items are named from `projectsWork`'s containers.
	const scopeConflicts = new ScopeConflicts(() => workProjects);
	$effect(() => {
		if (!ready || (workView !== "conflicts" && workView !== "ready")) return;
		void workProjects;
		return untrack(() => scopeConflicts.follow());
	});
	const conflictRows = $derived(workView === "conflicts" || workView === "ready" ? itemConflicts({ org: slug, projects: workProjects, conflicts: scopeConflicts.byProject, containers: projectsWork.byProject }) : []);
	/** A project opens in Code on its first worktree. */
	function workHref(projectId: string, containerId: string): string {
		const key = workProjects.find((p) => p.id === projectId)?.key ?? scope;
		const container = projectsWork.byProject[projectId]?.find((c) => c.id === containerId);
		const repo = container?.repos?.find((r) => r.mode === "worktree");
		return container && repo ? `/${slug}/${key}/code?root=${encodeURIComponent(`worktree:${container.slug}:${repo.repoSlug}`)}` : `/${slug}/${key}/code`;
	}
	function openWork(containerId: string) {
		const projectId = projectsWork.projectOf(containerId);
		if (projectId) void goto(workHref(projectId, containerId));
	}
	async function enqueueWork(projectId: string, ids: string[]) {
		if (await projectsWork.enqueue(projectId, ids)) void queues.refresh(projectId);
	}

	// W7: "Plan it" in the list head (an item made from what is written, started with Plan first) and Start work on rows.
	const start = new StartWorkState(httpStartWork);
	const work = new ItemWork(httpItemWork(start, toast), () => project?.id ?? null, (id) => void list.refresh([id]));
	const planner = new ComposerState(appComposer({ workspace: () => project?.id ?? null }));
	$effect(() => {
		if (project?.id) untrack(() => planner.setKey(`plan-it:${project.id}`));
	});
	$effect(() => {
		if (listing && project?.id) untrack(() => void start.load());
	});

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	// The view and what is typed make the query; a new one reads the list again.
	$effect(() => list.setView(view));
	$effect(() => {
		if (!listing) return;
		void queryOf(list.view, list.typed);
		void project;
		untrack(() => void list.load());
	});
	// The list holds its rows where they are while it is looked at; the board's cards change columns as work does.
	$effect(() => {
		list.holds = layout !== "board";
		if (listing) return untrack(() => list.follow());
	});
	// Every project's items: the sidebar's view is the filter it starts from.
	$effect(() => {
		if (!isAll) return;
		const q = view.q;
		untrack(() => void all.setQuery(q));
	});
	$effect(() => {
		if (!cycleView || !project) return;
		void project.id;
		untrack(() => void cycles.load());
	});
	// `?new=1` (⌘K Add an item…): the quick add opens, and the address forgets it.
	$effect(() => {
		if (!ready || page.url.searchParams.get(NEW_PARAM) !== "1") return;
		untrack(() => {
			const url = new URL(page.url.href);
			url.searchParams.delete(NEW_PARAM);
			if (canCreate) {
				if (cycleView) url.searchParams.delete("view");
				if (layout === "board") url.searchParams.set("layout", "list");
				list.adding = "planned";
			}
			void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
		});
	});
	$effect(() => board.restore(project?.id ?? "all"));

	// `?item=` is the split detail's item: the list's open row and the detail's load follow the address.
	let synced: string | null = null; // the `?item=` both sides last agreed on
	$effect(() => {
		const key = openKey;
		if (key === synced) return;
		synced = key;
		untrack(() => list.show(key));
	});
	$effect(() => {
		const key = list.open;
		if (key === synced) return;
		synced = key;
		untrack(() => setOpen(key));
	});
	$effect(() => {
		if (!ready || !openKey || !org.org?.id) return;
		const [orgId, ref, projectId] = [org.org.id, openKey, project?.id ?? null];
		untrack(() => void detail.load(orgId, ref, projectId));
	});
	$effect(() => {
		if (openKey && detail.status === "ready" && detail.item?.id) return untrack(() => detail.follow());
	});
	$effect(() => {
		if (!panel || !openKey || !detail.item) return;
		return panel.setObject({ id: detail.item.id, kind: "item", title: `${detail.key} ${detail.title}`, ref: `item:${detail.key}`, href: itemHref(slug, scope, detail.key), props: detail.props, comments: true });
	});

	// ⌘K: New in this app opens the quick add; Rename the open item's title.
	$effect(() => {
		if (!canCreate) return;
		return commands.provide("compose", () => {
			if (layout === "board") setLayout("list");
			list.adding = "planned";
		});
	});
	$effect(() => {
		if (!openKey) return;
		return commands.provide("rename", () => void (renameRequest += 1));
	});

	function setParam(name: string, value: string | null) {
		const url = new URL(page.url.href);
		if (value) url.searchParams.set(name, value);
		else url.searchParams.delete(name);
		if (url.search === page.url.search) return;
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}
	function setOpen(key: string | null) {
		if (phone && key) {
			void goto(itemHref(slug, scope, key));
			return;
		}
		setParam("item", key);
	}
	/** What is chosen in a row's or a card's right-click menu. */
	function itemAct(item: ItemSummary, act: ItemMenuAct) {
		const href = itemHref(slug, scope, item.key);
		if (act === "open") setOpen(item.key);
		else if (act === "page") openPage(item.key);
		else if (act === "tab") openInTab?.(href, "tab");
		else if (act === "copy-link") void copyText(new URL(href, location.origin).href).then(() => toast("Link copied"));
		else if (act === "copy-key") void copyText(item.key).then(() => toast(`Copied ${item.key}`));
		else if (act === "start") void work.start(item, start.planFirst);
		else if (act === "delete") void list.remove([item.key]);
		else if (act !== "select") void list.move([item.key], act === "derived" ? null : act);
	}
	// The head switches List and Board. W20: a phone has no sidebar, so its button opens every view in a sheet.
	let viewsOpen = $state(false); // ui-state: the phone's views sheet is open
	const layouts = $derived([
		{ value: project ? "list" : "all", label: "List", icon: "list" as const },
		{ value: "board", label: "Board", icon: "layout-dashboard" as const },
	]);
	const viewItems = $derived([...layouts, ...(project ? [{ value: "cycles", label: "Cycles", icon: "refresh-cw" as const }] : []), { value: "ready", label: "Ready to ship", icon: "upload" as const }]);
	const viewValue = $derived(workView ?? (project ? shown : layout === "board" ? "board" : "all"));
	function setLayout(value: "list" | "board") {
		setParam("layout", value === view.layout ? null : value);
	}
	/** The view switch: List and Board are layouts of the list; Cycles and the work views are their own. */
	function setShown(value: string) {
		if (value === "all") {
			const url = new URL(page.url.href);
			url.searchParams.delete("view");
			url.searchParams.delete("layout");
			url.searchParams.delete("item");
			if (url.search !== page.url.search) void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
			return;
		}
		if (value === "cycles" || value === "projects" || value === "ready" || value === "conflicts") {
			const url = new URL(page.url.href);
			url.searchParams.set("view", value);
			url.searchParams.delete("layout");
			url.searchParams.delete("item");
			void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
			return;
		}
		const url = new URL(page.url.href);
		if (cycleView || workView) url.searchParams.delete("view");
		const base = cycleView || workView ? "list" : view.layout;
		if (value === base) url.searchParams.delete("layout");
		else url.searchParams.set("layout", value);
		if (url.search !== page.url.search) void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}
	function openImport() {
		moreOpen = false;
		importer.reset();
		importing = true;
	}
	async function submitImport() {
		const result = await importer.submit();
		if (!result) return;
		if (cycleView) void cycles.load();
		else void list.load();
		if (!result.skipped.length) importing = false;
	}
	const projectName = (id: string) => scopes.projects.find((p) => p.id === id)?.name ?? "";
	const openPage = (key: string) => void goto(itemHref(slug, scope, key));
	function clearFilter() {
		list.setTyped("");
		if (view.id) setParam("view", null);
	}
</script>

<svelte:head><title>{view.id ? `${view.label} · ` : ""}Items</title></svelte:head>

{#snippet headActions()}
	{#if ready && phone}
		{@const current = viewItems.find((v) => v.value === viewValue) ?? viewItems[0]!}
		<Button variant="secondary" icon={current.icon} haspopup="dialog" expanded={viewsOpen} onclick={() => (viewsOpen = true)} data-items-views>
			{current.label}<Icon name="chevron-down" class="p-i" />
		</Button>
	{:else if ready && (listing || isAll)}
		<Segmented items={layouts} value={viewValue} onchange={setShown} label="View" compact={narrowBar} data-items-layout />
	{/if}
	{#if canCreate}
		<Button variant="secondary" icon="plus" onclick={() => { if (cycleView || layout === "board") setShown("list"); list.adding = "planned"; }} data-items-new>{phone ? "New" : "New item"}</Button>
	{:else if ready && project === null && scopes.projects.length}
		<!-- Every project: New item asks which project it goes in. -->
		<span bind:this={newButton} class="more">
			<Button variant="secondary" icon="plus" haspopup="menu" expanded={newOpen} onclick={() => (newOpen = !newOpen)} data-items-new>{phone ? "New" : "New item"}<Icon name="chevron-down" class="p-i" /></Button>
		</span>
	{/if}
	{#if ready}
		<span bind:this={moreButton} class="more">
			<IconButton label="More" size={phone ? 44 : 28} onclick={() => (moreOpen = !moreOpen)} data-items-more><Icon name="ellipsis" class="p-i" /></IconButton>
		</span>
	{/if}
{/snippet}

<div class="items-page" class:with-detail={!!openKey && !phone && listing} class:phone data-items-page={isAll ? "all" : shown} bind:clientWidth={pageWidth}>
	<!-- A phone: the top bar is the page's one header (it says Items); the view switch, New and ⋯ sit in the bar. -->
	<PageShell title={phone ? undefined : isAll ? (view.id ? `${view.label} · All projects` : "All items") : view.id ? view.label : "Items"} actions={phone ? undefined : headActions}>
		{#snippet bar()}
			{#if phone}
				<div class="bar phone-bar" data-items-bar>
					{#if listing}
						{@const terms = list.typed.trim() ? list.typed.trim().split(/\s+/).length : 0}
						<Button variant={terms ? "secondary" : "ghost"} icon="list-filter" haspopup="dialog" expanded={filterOpen} onclick={() => (filterOpen = true)} data-items-filter-open>
							{terms ? `Filter · ${terms}` : "Filter"}
						</Button>
						<!-- The count is in each group's head and in the Filter sheet's Show button: the bar stays one line. -->
					{/if}
					<span class="grow"></span>
					{@render headActions()}
				</div>
			{:else if listing}
			<div class="bar">
			<label class="filter">
				<Icon name="search" class="p-i" />
				<input
					bind:this={filterInput}
					class="p-input"
					value={list.typed}
					placeholder={view.q ? `${view.q} · filter, e.g. priority:high` : "Filter, e.g. status:planned priority:high  (/)"}
					aria-label="Filter items"
					oninput={(e) => list.setTyped(e.currentTarget.value)}
					onkeydown={(e) => e.key === "Escape" && (e.currentTarget.value ? list.setTyped("") : e.currentTarget.blur())}
					data-items-filter
				/>
			</label>
			{#if list.invalid.length}<span class="p-c3">Not understood: {list.invalid.join(", ")}</span>{/if}
			<span class="p-c3 p-num count">{list.loaded ? plural(list.total, "item") : ""}</span>
			{#if layout === "list"}
				<span bind:this={groupButton}>
					<Button variant="ghost" size="sm" icon="layers" haspopup="menu" expanded={groupOpen} onclick={() => (groupOpen = !groupOpen)} data-items-group-by={list.groupBy}>
						{`Group: ${groupLabel}`}<Icon name="chevron-down" class="p-i" />
					</Button>
				</span>
			{/if}
			</div>
			{/if}
		{/snippet}

		{#if scopes.error}
			<EmptyState size="page" title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState size="page" title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if workView === "projects"}
			<div class="body">
				<div class="main" data-items-view="projects">
					{#if projectsWork.error}
						<EmptyState size="page" title="The projects could not be read" icon="triangle-alert">{projectsWork.error}</EmptyState>
					{:else if projectsWork.loaded && !projectsWork.groups.length}
						<EmptyState size="page" title="No item has work yet" icon="table">Start work on an item and its agent, branch, diff, pull request and checks show here.</EmptyState>
					{:else}
						<ItemsTable groups={projectsWork.groups} {folded} label={project ? `Projects of ${project.name}` : "Projects"} onopen={openWork} onfold={(id) => (folded = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id])} />
					{/if}
				</div>
			</div>
		{:else if workView === "ready"}
			<div class="body">
				<div class="main" data-items-view="ready">
					{#if projectsWork.error || queues.error}
						<EmptyState size="page" title="Ready to ship could not be read" icon="triangle-alert">{projectsWork.error ?? queues.error}</EmptyState>
					{:else}
						{#if scopeConflicts.loaded && conflictRows.length}<ConflictsView rows={conflictRows} titled={!project} {phone} />{/if}
						<ReadyToShipView
							sections={workProjects.map((p) => ({ id: p.id, name: p.name, ready: projectsWork.ready(p.id, queues.queues[p.id]?.items ?? []), queue: queues.queues[p.id], settingsHref: `/${slug}/${p.key}/settings` }))}
							titled={!project}
							queuing={projectsWork.queuing}
							busy={queues.busy}
							{phone}
							loading={!projectsWork.loaded || !queues.loaded || !scopeConflicts.loaded}
							openHref={workHref}
							onenqueue={(p, ids) => void enqueueWork(p, ids)}
							onmove={(p, id, before) => void queues.move(p, id, before)}
							onstep={(p, id, by) => void queues.step(p, id, by)}
							onretry={(p, id) => void queues.retry(p, id)}
							onremove={(p, id) => void queues.remove(p, id)}
							onpause={(p) => void queues.pause(p)}
							onresume={(p) => void queues.resume(p)}
						/>
					{/if}
				</div>
			</div>
		{:else if workView === "conflicts"}
			<div class="body">
				<div class="main" data-items-view="conflicts">
					<ConflictsView rows={conflictRows} titled={!project} {phone} loading={!scopeConflicts.loaded} error={scopeConflicts.error} />
				</div>
			</div>
		{:else if isAll}
			<div class="body">
				<div class="main">
					<AllItems
						q={all.q}
						groups={all.groups}
						display={all.display}
						archived={all.archived}
						invalid={all.invalid}
						loading={all.loading}
						error={all.error}
						more={!!all.list?.nextCursor}
						total={all.list?.total ?? 0}
						{projectName}
						directory={all.directory}
						href={(key) => itemHref(slug, scope, key)}
						onquery={(q) => void all.setQuery(q)}
						onarchived={(on) => void all.setArchived(on)}
						ondisplay={(patch) => void all.setDisplay(patch)}
						oncolumn={(column) => void all.toggleColumn(column)}
						ongroup={(id) => all.toggleGroup(id)}
						onmore={() => void all.more()}
					/>
				</div>
			</div>
		{:else if cycleView}
			<div class="body">
				<div class="main">
					<CyclesView rows={cycles.rows} backlog={cycles.backlog} loading={cycles.loading} error={cycles.error} href={(key) => itemHref(slug, scope, key)} onimport={openImport} />
				</div>
			</div>
		{:else}
			<div class="body">
				<div class="main">
					{#if layout === "board"}
						<ItemsBoard {board} {phone} {canCreate} onopen={(key) => setOpen(key)} onmenu={itemAct}>
							{#snippet cardStart(row)}
								<StartWork
									agent={start.choice?.agent ?? "claude"}
									account={start.choice?.account ?? ""}
									accounts={start.choices.map((c) => ({ agent: c.agent, account: c.account, owner: c.owner }))}
									planFirst={start.planFirst}
									busy={work.starting === row.key}
									onstart={() => void work.start(row, start.planFirst)}
									onpick={(c) => start.pick(c)}
									onplanfirst={(on) => (start.planFirst = on)}
								/>
							{/snippet}
						</ItemsBoard>
					{:else}
						<ItemsList
							{list}
							{canCreate}
							{scopeName}
							onpage={openPage}
							onclearfilter={clearFilter}
							onfilter={() => (phone ? (filterOpen = true) : filterInput?.focus())}
							workOf={(item) => rowWork(item, containerOf(item), queued.get(item.key) ?? null)}
							assigneeOf={(item) => (item.assigneeUserId ? memberName(item.assigneeUserId) : null)}
							onaction={(item, tab) => openOn(item.key, tab)}
							onmenu={itemAct}
							onrowstart={phone && project ? (item) => (sheetRow = item) : undefined}
						>
							{#snippet head()}
								{#if canCreate}
									<Composer
										{...composerProps(planner)}
										placeholder="Describe the work, and an agent plans it for you to approve…"
										submitLabel="Plan it"
										submitIcon="list-checks"
										submitVariant={openKey && !phone ? "secondary" : "primary"}
										sources={["upload", "link"]}
										objects={composerLinks(planner).props}
										model={composerModel().props}
										compact
										rows={1}
										busy={work.planning}
										error={work.error ?? planner.error}
										label="Plan it"
										class="plan-it"
										onSubmit={() => void planner.submit((m) => work.planIt(m))}
									/>
								{/if}
							{/snippet}
							{#snippet rowStart(row)}
								<StartWork
									agent={start.choice?.agent ?? "claude"}
									account={start.choice?.account ?? ""}
									accounts={menuChoices(start.choices)}
									planFirst={start.planFirst}
									onconnect={() => void goto(agentSettingsHrefs(org.org?.slug ?? "", project?.key).connect)}
									busy={work.starting === row.key}
									onstart={() => void work.start(row, start.planFirst)}
									onpick={(c) => start.pick(c)}
									onplanfirst={(on) => (start.planFirst = on)}
								/>
							{/snippet}
						</ItemsList>
					{/if}
				</div>
				{#if openKey && !phone}
					<Resize value={detailWidth.at(pageWidth)} min={detailWidth.min(pageWidth)} max={detailWidth.max(pageWidth)} dir={-1} label="Resize the open item" onChange={(px) => detailWidth.set(px)} onReset={() => detailWidth.reset()} />
					<aside class="detail" style:width={`${detailWidth.at(pageWidth)}px`} aria-label="Item" data-items-detail={openKey}>
						<ItemDetail
							detail={detailView}
							org={slug}
							{scope}
							registry={viewRegistry}
							split
							fullHref={itemHref(slug, scope, openKey, detail.tabParam)}
							{renameRequest}
							{phone}
							ontab={(value) => detail.setTab(value)}
							onclose={() => setOpen(null)}
							onbacktolist={() => setOpen(null)}
						/>
					</aside>
				{/if}
			</div>
		{/if}
	</PageShell>
</div>

{#if filterOpen && phone}
	<!-- A phone's filters: the query and how the list is grouped, in a sheet opened from the bar's Filter. -->
	<BottomSheet label="Filter items" title="Filter" onclose={() => (filterOpen = false)} data-items-filter-sheet>
		<div class="filter-sheet">
			<label class="filter">
				<Icon name="search" class="p-i" />
				<input
					bind:this={filterInput}
					class="p-input"
					value={list.typed}
					placeholder={view.q ? `${view.q} · e.g. priority:high` : "e.g. status:planned priority:high"}
					aria-label="Filter items"
					oninput={(e) => list.setTyped(e.currentTarget.value)}
					onkeydown={(e) => e.key === "Enter" && (filterOpen = false)}
					data-items-filter
				/>
			</label>
			{#if list.invalid.length}<span class="p-c3">Not understood: {list.invalid.join(", ")}</span>{/if}
			{#if layout === "list"}
				<div class="p-c3 p-sm">Group by</div>
				<div class="groups" role="group" aria-label="Group by">
					{#each GROUP_BY as g (g.id)}
						<Button variant={g.id === list.groupBy ? "secondary" : "ghost"} icon={g.id === list.groupBy ? "check" : undefined} onclick={() => list.setGroupBy(g.id)} data-items-group-by={g.id === list.groupBy ? g.id : undefined}>{g.label}</Button>
					{/each}
				</div>
			{/if}
		</div>
		{#snippet foot()}
			<Button variant="ghost" disabled={!list.typed} onclick={() => list.setTyped("")}>Clear</Button>
			<Button variant="primary" onclick={() => (filterOpen = false)}>Show {list.loaded ? plural(list.total, "item") : "items"}</Button>
		{/snippet}
	</BottomSheet>
{/if}

{#if viewsOpen && phone}
	<ViewsSheet views={viewItems} value={viewValue} onchange={setShown} onclose={() => (viewsOpen = false)} />
{/if}

{#if sheetRow && phone}
	{@const row = sheetRow}
	<StartWorkSheet
		title={`Start ${row.key}`}
		agent={start.choice?.agent ?? "claude"}
		account={start.choice?.account ?? ""}
		accounts={menuChoices(start.choices.filter((c) => !c.expired))}
		planFirst={start.planFirst}
		places={start.places}
		place={start.place.id}
		busy={work.starting === row.key}
		onstart={() => {
			sheetRow = null;
			void work.start(row, start.planFirst);
		}}
		onpick={(c) => start.pick(c)}
		onplanfirst={(on) => (start.planFirst = on)}
		onplace={(id) => start.pickPlace(id)}
		onclose={() => (sheetRow = null)}
	/>
{/if}

{#if groupOpen && groupButton}
	<Menu anchor={groupButton} label="Group by" placement="bottom-end" onclose={() => (groupOpen = false)}>
		{#each GROUP_BY as g (g.id)}
			<MenuItem icon={g.id === list.groupBy ? "check" : undefined} onselect={() => { groupOpen = false; list.setGroupBy(g.id); }}>{g.label}</MenuItem>
		{/each}
	</Menu>
{/if}

{#if newOpen && newButton}
	<Menu anchor={newButton} label="New item in" placement="bottom-end" onclose={() => (newOpen = false)}>
		{#each scopes.projects as p (p.id)}
			<MenuItem icon="folder" onselect={() => { newOpen = false; void goto(`/${slug}/${scopeOf(p)}/items?${NEW_PARAM}=1`); }}>{p.name}</MenuItem>
		{/each}
	</Menu>
{/if}

{#if moreOpen && moreButton}
	<Menu anchor={moreButton} label="Items actions" placement="bottom-end" onclose={() => (moreOpen = false)}>
		{#if canCreate}<MenuItem icon="upload" onselect={openImport}>Import CSV or TSV…</MenuItem>{/if}
		<MenuItem icon="table" onselect={() => { moreOpen = false; setShown("projects"); }}>Work table</MenuItem>
		<MenuItem icon="git-merge" onselect={() => { moreOpen = false; setShown("conflicts"); }}>Conflicts</MenuItem>
	</Menu>
{/if}

{#if importing}
	<ImportDialog
		text={importer.text}
		preview={importer.preview}
		withCycle={importer.withCycle}
		cycleName={importer.cycleName}
		startsOn={importer.startsOn}
		endsOn={importer.endsOn}
		cycleProblem={importer.cycleProblem}
		ready={importer.ready}
		busy={importer.busy}
		error={importer.error}
		skipped={importer.result?.skipped ?? []}
		ontext={(value) => (importer.text = value)}
		oncycle={(patch) => Object.assign(importer, patch)}
		onsubmit={() => void submitImport()}
		onclose={() => (importing = false)}
	/>
{/if}

<style>
	.items-page {
		display: flex;
		flex: 1;
		height: 100%;
		min-height: 0;
	}
	.items-page > :global(.p-main) {
		grid-area: auto;
		flex: 1;
		min-width: 0;
	}
	.bar {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.filter {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s1);
		max-width: 520px;
		color: var(--text-3);
	}
	.filter input {
		flex: 1;
	}
	.count {
		margin-left: auto;
	}
	/* A phone: one bar under the top bar (Filter, the count, the view, New, ⋯), never wider than the screen. */
	.phone-bar {
		gap: var(--s1);
		padding: var(--s1) var(--s2);
	}
	.phone-bar .grow {
		flex: 1;
	}
	.phone-bar :global(.p-btn) {
		flex: none;
	}
	.filter-sheet {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s2);
	}
	.filter-sheet .filter {
		max-width: none;
	}
	.groups {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
	}
	.body {
		display: flex;
		height: 100%;
		min-height: 0;
	}
	.main {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		overflow: auto;
	}
	.detail {
		display: flex;
		flex: none;
		background: var(--panel);
		overflow: hidden;
	}
	/* Plan it is the list's one primary: a thumb's height on a phone. */
	:global(.p-phone .plan-it [data-composer-send]) {
		height: var(--row-touch);
	}
</style>
