<script lang="ts">
	/*
	 * The one sidebar of a workspace: its places (Quick start, Pinned, Monitors, Files), its boards, every open project
	 * grouped by what it needs, and the open tab's blocks as a tree ("On this tab"). Collapsed it is a rail of icons. It
	 * sits beside the page on every page, so going somewhere never moves it; a narrow window has it as a drawer, and a
	 * phone opens only its Boards or its Projects section from the bottom bar. A board's tabs are in the bottom bar.
	 * ⌘/Ctrl- and Shift-click select several projects; with Done ones among them, a bar queues them for merge.
	 */
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { ConfirmDialog, Icon, ListRow, Menu, MenuDivider, MenuItem, SidebarClosedRow, SidebarContainerRow, Status, WorkspaceNav, type ListItem, type NavBoard, type NavPlace, type StatusTone } from "@yard/shared/ui";
	import { outlineItems } from "#lib/canvas/list-rows.ts";
	import { queueCaption } from "#lib/container/merge-queue.ts";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { backgroundCaption, containerProgress, statusCriteria, workingCaption, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { tabHref, type WorkspacePlace } from "./places.ts";
	import { GROUP_HEADING, groupProjects, projectStatus } from "./project-groups.ts";
	import { ProjectSelection } from "./project-selection.svelte.ts";
	import QueueMergeDialog from "./QueueMergeDialog.svelte";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** Open (the lists), or collapsed to the rail. */
		open: boolean;
		/** `beside` the page, a narrow window's `drawer`, or a phone's `sheet` with one section. */
		variant: "beside" | "drawer" | "sheet";
		/** A phone's sheet: only this section. */
		only?: "boards" | "projects";
		/** The workspace's address, `/<org>/w/<workspace>`. */
		base: string;
		/** The place on screen. */
		place: WorkspacePlace;
		ontoggle: (open: boolean) => void;
		/** Quick start's progress: the row "Quick start, 2 of 5" shows only while this is given. */
		quickStart?: { done: number; total: number } | null;
		/** What the Monitors row says at its right: how many there are, or a few words ("6 to merge"). */
		monitors?: { count?: number; note?: { label: string; tone?: StatusTone } } | null;
		/** Shown at the top of a drawer: the organization switcher, which a narrow top bar has no room for. */
		header?: Snippet;
	}

	let { session, open, variant, only, base, place, ontoggle, quickStart = null, monitors = null, header }: Props = $props();

	const toggleKeys = formatKeys("Mod+B");
	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containers);
	const store = $derived(session.containerState);
	const closed = $derived(store?.closed ?? []);
	const canEdit = $derived(session.canEdit);
	const sheets = $derived(session.sheets);

	/** Going somewhere from a drawer or a sheet closes it. */
	function navigate(href: string) {
		void goto(href);
		if (variant !== "beside") ontoggle(false);
	}

	// ── Places ──────────────────────────────────────────────────────────
	const places = $derived<NavPlace[]>([
		...(quickStart ? [{ id: "start", label: "Quick start", icon: "check-circle" as const, href: `${base}/start`, current: place === "start", note: { label: `${quickStart.done} of ${quickStart.total}` } }] : []),
		{ id: "pinned", label: "Pinned", icon: "pin", href: `${base}/pinned`, current: place === "pinned", count: session.pinnedIndex.entries.length || undefined },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, current: place === "monitors", count: monitors?.count, note: monitors?.note },
		{ id: "files", label: "Files", icon: "folder", href: `${base}/files`, current: place === "files" },
	]);

	// ── Boards ──────────────────────────────────────────────────────────
	/** The tab last shown on each board in this page's life: a board's row goes back to it. */
	let lastTab = $state.raw<Record<string, string | null>>({});
	const openBoard = $derived(place === "board" ? sheets?.boardOf(session.sheetId) : undefined);
	$effect(() => {
		const board = openBoard;
		const tab = session.sheetId;
		if (board && lastTab[board.id] !== tab) lastTab = { ...lastTab, [board.id]: tab };
	});
	const boards = $derived<NavBoard[]>(
		(sheets?.boards ?? []).map((board) => {
			const tabs = sheets!.tabsOf(board.id);
			const remembered = lastTab[board.id];
			const tab = tabs.find((sheet) => sheet.id === remembered) ?? tabs[0];
			const manage = canEdit && board.canManage;
			return { id: board.id, name: board.name, icon: board.icon ?? undefined, href: tabHref(base, tab?.id ?? null), current: openBoard?.id === board.id, tabs: tabs.length, canEdit: manage, canDelete: manage && !board.first };
		}),
	);
	let renamingBoard = $state<string | null>(null);
	let creatingBoard = $state(false);
	let deletingBoard = $state.raw<{ id: string; name: string; tabs: number } | null>(null);
	let deleteBusy = $state(false);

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

	// ── On this tab ─────────────────────────────────────────────────────
	const tab = $derived(place === "board" ? session.openTab : null);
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

	// ── Projects ────────────────────────────────────────────────────────
	/** The project whose row menu is open, and the button it hangs from. */
	let menu = $state.raw<{ container: ContainerDto; anchor: HTMLElement } | null>(null);
	let closedOpen = $state(false);
	let queueOpen = $state(false);
	/** The project whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null);

	async function rename(container: ContainerDto, title: string) {
		renaming = null;
		if (!store) return;
		if (!(await store.rename(container.id, title))) session.toast(store.error ?? "The project could not be renamed.", "error");
	}

	let query = $state("");
	const found = $derived(containers.filter((c) => !query.trim() || `${c.title} ${c.slug} ${c.repos.map((r) => r.branch).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase())));
	const groups = $derived(groupProjects(found));

	function toggleClosed() {
		closedOpen = !closedOpen;
		// Read again on opening: a project closed while this tab was not listening is still listed.
		if (closedOpen) void store?.loadClosed();
	}

	/** Quick action: the agent stops, and the project is a draft again. */
	async function stop(container: ContainerDto) {
		if (!store) return;
		if (await store.stop(container.id)) session.toast(`Stopped the agent of "${container.title}", back to draft`);
		else session.toast(store.error ?? "The agent could not be stopped.", "error");
	}

	/** Quick action: start the work on a draft, or go on with work the agent stopped short of. */
	async function start(container: ContainerDto) {
		if (!store) return;
		if (!(await store.start(container.id))) session.toast(store.error ?? "The agent could not be started.", "error");
	}

	/** What starting would be for this project right now; null when it is not the next step. */
	function startLabel(container: ContainerDto): string | null {
		if (container.agentState === "running" || container.agentState === "awaiting_input") return null;
		return container.status === "draft" ? "Start work" : container.status === "ready" ? "Resume" : null;
	}

	/** "New project": the Write spec dialog, with the blocks selected on the canvas on screen (if any) as context. */
	function newProject() {
		const blocks = session.contextBlocks;
		session.createSpec(blocks, blocks.length > 0 ? (session.openContainerDto?.slug ?? null) : null);
	}

	// Several at once, and the merge queue.
	const selection = new ProjectSelection();
	const order = $derived(containers.map((container) => container.id));
	$effect(() => selection.prune(order));
	const picked = $derived(selection.ordered(order).map((id) => containers.find((container) => container.id === id)!));
	/** What "Queue for merge" takes from a selection: Done projects that are not in the queue yet (a failed one is retried). */
	const queueable = (container: ContainerDto) => container.status === "done" && (!container.mergeQueue || container.mergeQueue.state === "failed");
	const pickedDone = $derived(picked.filter(queueable));
	/** The projects waiting for the confirm, in queue order, and how many of the selection were left out. */
	let queueing = $state.raw<{ items: ContainerDto[]; skipped: number } | null>(null);

	/** A plain click opens the project; with ⌘/Ctrl it is added to (or taken from) the selection, with Shift the rows between. */
	function rowClick(container: ContainerDto, event: MouseEvent) {
		if (event.metaKey || event.ctrlKey) selection.toggle(container.id);
		else if (event.shiftKey) selection.range(order, container.id, session.openContainerDto?.id ?? null);
		else {
			selection.clear();
			session.openContainer(container.id, container.slug);
			// Picking a project in a drawer is going there: the drawer closes.
			if (variant !== "beside") ontoggle(false);
		}
	}

	function askQueue(items: ContainerDto[], skipped = 0) {
		if (items.length === 0) session.toast("Only Done projects can be queued for merge.", "error");
		else queueing = { items, skipped };
	}

	async function queue(options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }) {
		if (!store || !queueing) return;
		const items = queueing.items;
		const skipped = await store.enqueueMerge(
			items.map((container) => container.id),
			options,
		);
		queueing = null;
		if (!skipped) return session.toast(store.error ?? "The projects could not be queued.", "error");
		selection.clear();
		const queued = items.length - skipped.length;
		const left = skipped.length ? `. ${skipped.length} not queued: ${skipped[0]!.reason}` : "";
		session.toast(queued === 1 ? `Queued "${items.find((item) => !skipped.some((s) => s.containerId === item.id))?.title}" for merge${left}` : `Queued ${queued} projects for merge${left}`, queued ? undefined : "error");
	}

	async function dequeue(container: ContainerDto) {
		if (!store) return;
		if (await store.dequeueMerge(container.id)) session.toast(`Removed "${container.title}" from the merge queue`);
		else session.toast(store.error ?? "It could not be removed from the merge queue.", "error");
	}

	async function retryMerge(container: ContainerDto) {
		if (!store) return;
		if (await store.retryMerge(container.id)) session.toast(`"${container.title}" is back in the merge queue`);
		else session.toast(store.error ?? "It could not be queued again.", "error");
	}

	/** The projects the merge queue still works on (failed ones wait for Retry), and whether it is paused. */
	const inQueue = $derived(containers.filter((container) => container.mergeQueue && container.mergeQueue.state !== "failed"));
	const queuePaused = $derived(inQueue.some((container) => container.mergeQueue?.paused));

	async function pauseQueue(pause: boolean) {
		if (!store) return;
		if (await (pause ? store.pauseMergeQueue() : store.resumeMergeQueue())) session.toast(pause ? "Merge queue paused" : "Merge queue resumed");
		else session.toast(store.error ?? `The merge queue could not be ${pause ? "paused" : "resumed"}.`, "error");
	}

	async function reopen(container: ContainerDto) {
		if (!store) return;
		if (await store.reopen(container.id)) {
			session.toast(`Reopened "${container.title}"`);
			session.openContainer(container.id, container.slug);
		} else session.toast(store.error ?? "The project could not be reopened.", "error");
	}

	const FOLD = "flex min-h-9 w-full flex-none items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-body text-fg hover:bg-surface-hover max-sm:min-h-11";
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
	{only}
	{places}
	{boards}
	onaddboard={canEdit && sheets?.loaded ? () => void addBoard() : undefined}
	{renamingBoard}
	onboardrenamestart={(id) => (renamingBoard = id)}
	onboardrename={(id, name) => void renameBoard(id, name)}
	onboardicon={(id, icon) => void sheets?.setBoardIcon(id, icon).catch((err) => session.toast(errorText(err), "error"))}
	onboardmove={(id, by) => void sheets?.moveBoard(id, by).catch((err) => session.toast(errorText(err), "error"))}
	onboarddelete={(id) => {
		const board = sheets?.boards.find((b) => b.id === id);
		if (board) deletingBoard = { id, name: board.name, tabs: sheets!.tabsOf(id).length };
	}}
	onnavigate={navigate}
	projectCount={containers.length}
	onaddproject={canEdit ? newProject : undefined}
	{ontoggle}
	{toggleKeys}
	{header}
	outline={tab && !only ? outlineSection : undefined}
	{outlineCount}
>
	{#snippet railProjects()}
		{#each containers as container (container.id)}
			{@const status = projectStatus(container)}
			<a
				href="{base}/c/{container.slug}"
				class={["grid size-10 flex-none place-items-center rounded-control no-underline", session.view === container.slug ? "bg-surface-active" : "hover:bg-surface-hover"]}
				aria-label="{container.title}: {status.label}"
				aria-current={session.view === container.slug ? "page" : undefined}
				data-rail-project={container.slug}
				onclick={(event) => {
					event.preventDefault();
					session.openContainer(container.id, container.slug);
				}}
			>
				<Status variant="icon" label={status.label} tone={status.tone} title="{container.title}: {status.label}" />
			</a>
		{/each}
	{/snippet}

	{#snippet projects()}
		{#if containers.length > 3}
			<label data-field="box" class="mx-1 mb-1 flex h-9 flex-none items-center gap-2 rounded-control border border-gray-9 bg-surface px-2.5 max-sm:h-11">
				<Icon name="search" size={16} class="flex-none text-fg-muted" />
				<span class="sr-only">Find a project</span>
				<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none! placeholder:text-fg-muted" placeholder="Find a project" bind:value={query} />
			</label>
		{/if}
		{#each groups as entry (entry.group)}
			<section class="flex flex-col gap-1" aria-labelledby="projects-{variant}-{entry.group}" data-project-group={entry.group}>
				<h3 id="projects-{variant}-{entry.group}" class="m-0 px-2 pt-1 text-small font-normal text-fg-muted">{GROUP_HEADING[entry.group]}</h3>
				{#each entry.items as container (container.id)}
					{@const progress = containerProgress(container)}
					{@const caption = workingCaption(container)}
					{@const starts = canEdit ? startLabel(container) : null}
					{@const busy = !!store?.isBusy(container.id)}
					<div class="flex flex-none flex-col" data-container-row={container.slug} data-selected={selection.has(container.id) || undefined} data-merge-queue-state={container.mergeQueue?.state} data-status={container.status} data-agent={container.agentState} data-progress={progress?.percent} data-progress-source={progress?.source} data-progress-blocked={progress?.blocked || undefined}>
						<SidebarContainerRow
							title={container.title}
							status={container.status}
							direct={container.flow === "direct"}
							agentState={container.agentState}
							criteria={statusCriteria(container)}
							statusTitle={container.agentState === "error" ? (container.error ?? undefined) : undefined}
							additions={container.additions}
							deletions={container.deletions}
							active={session.view === container.slug}
							{progress}
							phase={progress?.phase}
							blocked={progress?.blocked}
							caption={backgroundCaption(container) ?? caption ?? progress?.current ?? undefined}
							{busy}
							selected={selection.has(container.id)}
							queue={queueCaption(container)}
							dropId={container.id}
							onselect={(event) => rowClick(container, event)}
							onstop={canEdit && container.status === "ready" && (container.agentState === "running" || container.agentState === "background") ? () => void stop(container) : undefined}
							onstart={starts ? () => void start(container) : undefined}
							startLabel={starts ?? undefined}
							onclose={canEdit ? () => session.closeContainer(container.id, container.slug) : undefined}
							renaming={renaming === container.id}
							onrename={(title) => void rename(container, title)}
							onrenamecancel={() => (renaming = null)}
							renameHint={`The folder and branch keep the name ${container.slug}`}
							onmenu={canEdit ? (anchor) => (menu = menu?.container.id === container.id ? null : { container, anchor }) : undefined}
						/>
					</div>
				{/each}
			</section>
		{:else}
			<p class="m-0 mx-1 rounded-panel border border-dashed border-line-strong p-3 text-small text-fg-muted" data-projects-empty>
				{containers.length ? "No project matches." : "No open store. Select blocks on a board and choose Write spec, or press New project."}
			</p>
		{/each}

		{#if picked.length > 0}
			{@const notDone = picked.filter((container) => container.status !== "done").length}
			<!-- What can be done with the selected rows: for now, queue them for merge. -->
			<div class="mx-1 flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2" data-selection-bar={picked.length}>
				<div class="flex items-center gap-2">
					<span class="min-w-0 flex-1 truncate text-small text-fg">{picked.length} selected</span>
					<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover" data-selection-clear onclick={() => selection.clear()}>Clear</button>
				</div>
				{#if notDone > 0}
					<span class="text-small text-fg-muted" data-selection-note>{notDone === picked.length ? "None of them is done: only Done projects can be queued." : `${notDone} ${notDone === 1 ? "is" : "are"} not done and ${notDone === 1 ? "is" : "are"} left out.`}</span>
				{/if}
				{#if canEdit}
					<button type="button" class="h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body font-medium text-fg hover:bg-surface-hover disabled:opacity-60" disabled={pickedDone.length === 0 || !!store?.busy?.startsWith("queue:")} data-queue-selected onclick={() => askQueue(pickedDone, picked.length - pickedDone.length)}>Queue {pickedDone.length || ""} for merge</button>
				{/if}
			</div>
		{/if}

		{#if inQueue.length > 0}
			<!-- The workspace's merge queue, folded: how many it holds and the switch that stops it; unfolded, what waits in it. -->
			<div class="flex flex-none flex-col" data-merge-queue-strip={queuePaused ? "paused" : "running"}>
				<div class="flex items-center gap-1">
					<button type="button" class={FOLD} aria-expanded={queueOpen} data-merge-queue-fold onclick={() => (queueOpen = !queueOpen)}>
						<Icon name={queueOpen ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{#if queuePaused}<Status variant="plain" label="Merge queue paused" tone="warn" />{:else}Merge queue{/if}</span>
						<span class="flex-none text-small text-fg-muted">{inQueue.length}</span>
					</button>
					{#if canEdit}
						<button type="button" class="min-h-8 flex-none rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover disabled:opacity-60" disabled={!!store?.busy?.startsWith("queue-")} data-merge-queue-toggle onclick={() => void pauseQueue(!queuePaused)}>{queuePaused ? "Resume" : "Pause"}</button>
					{/if}
				</div>
				{#if queueOpen}
					<ul class="m-0 flex list-none flex-col p-0 pl-6" data-merge-queue-list>
						{#each inQueue as container (container.id)}
							<li class="flex min-h-8 items-center gap-2 px-2 text-small">
								<button type="button" class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-fg hover:underline" onclick={() => session.openContainer(container.id, container.slug)}>{container.title}</button>
								<span class="flex-none text-fg-muted">{queueCaption(container)?.label ?? ""}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if closed.length > 0}
			<!-- Finished and closed projects, folded: "Done, 12". -->
			<div class="flex flex-none flex-col" data-sidebar-section="closed" data-open={closedOpen ? "true" : "false"}>
				<button type="button" class={FOLD} aria-expanded={closedOpen} data-closed-section={closedOpen ? "open" : "folded"} data-closed-count={closed.length} onclick={toggleClosed}>
					<Icon name={closedOpen ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />
					<span class="min-w-0 flex-1 truncate">Done</span>
					<span class="flex-none text-small text-fg-muted">{closed.length}</span>
				</button>
				{#if closedOpen}
					<div class="flex flex-col gap-1 pl-2">
						{#each closed as container (container.id)}
							<div class="flex flex-none flex-col" data-closed-row={container.slug}>
								<SidebarClosedRow
									title={container.title}
									closed={relativeTime(container.closedAt)}
									active={session.view === container.slug}
									busy={!!store?.isBusy(container.id)}
									onselect={() => (session.openContainer(container.id, container.slug), variant !== "beside" && ontoggle(false))}
									onreopen={canEdit ? () => void reopen(container) : undefined}
									ondelete={canEdit ? () => session.deleteContainer(container.id, container.slug) : undefined}
								/>
							</div>
						{/each}
						<!-- Sizes, "Delete all" and the rest live in the workspace settings. -->
						<button type="button" class="min-h-8 flex-none self-start rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover" data-closed-manage onclick={() => openSettings("projects")}>Manage closed projects</button>
					</div>
				{/if}
			</div>
		{/if}
	{/snippet}
</WorkspaceNav>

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

{#if menu}
	{@const target = menu.container}
	<Menu anchor={menu.anchor} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem onselect={() => (renaming = target.id)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on the board" : "Add chat log to the board"}</MenuItem>
		{#if target.status === "done" && !target.mergeQueue}
			<MenuItem onselect={() => askQueue([target])}>Queue for merge</MenuItem>
		{:else if target.mergeQueue?.state === "failed"}
			<MenuItem onselect={() => void retryMerge(target)}>Retry merge</MenuItem>
			<MenuItem onselect={() => void dequeue(target)}>Remove from merge queue</MenuItem>
		{:else if target.mergeQueue}
			<MenuItem onselect={() => void dequeue(target)}>Remove from merge queue</MenuItem>
			<MenuItem onselect={() => void pauseQueue(!target.mergeQueue?.paused)}>{target.mergeQueue.paused ? "Resume merge queue" : "Pause merge queue"}</MenuItem>
		{/if}
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete…</MenuItem>
	</Menu>
{/if}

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
