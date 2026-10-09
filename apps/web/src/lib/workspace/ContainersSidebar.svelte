<script lang="ts">
	/*
	 * The left sidebar: the workspace's boards at the top, then every open project grouped by what it needs (Needs
	 * you, Ready for review, Running, Drafts), a field to find one, and the closed projects folded away at the bottom.
	 * Collapsed, it is a rail: one button that lists the boards, then one status icon per project. It floats over the
	 * board and sits beside the files and a project's page (the frame places it). ⌘/Ctrl- and Shift-click select several projects; with Done ones among them, a bar queues them for merge.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { Icon, IconButton, Menu, MenuDivider, MenuItem, SidebarClosedRow, SidebarContainerRow, Status } from "@yard/shared/ui";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import { GROUP_HEADING, groupProjects, projectStatus } from "./project-groups.ts";
	import { backgroundCaption, containerProgress, statusCriteria, workingCaption, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import { queueCaption } from "#lib/container/merge-queue.ts";
	import { ProjectSelection } from "./project-selection.svelte.ts";
	import QueueMergeDialog from "./QueueMergeDialog.svelte";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** Open (the list), or collapsed to the rail. */
		open: boolean;
		/** `float` over the board (an overlay with a shadow), `beside` the page, or a phone's `drawer` (always open). */
		place: "float" | "beside" | "drawer";
		ontoggle: (open: boolean) => void;
	}

	let { session, open, place, ontoggle }: Props = $props();

	// ── Boards: the sheets of the workspace root ─────────────────────────
	const boardBase = $derived(`/${session.orgSlug}/w/${session.workspace!.slug}`);
	const boardHref = (sheet: string | null) => (sheet ? `${boardBase}?sheet=${encodeURIComponent(sheet)}` : boardBase);
	const boards = $derived(session.sheets?.items.length ? session.sheets.items.map((sheet) => ({ id: sheet.id, name: sheet.name, restricted: sheet.access === "restricted" })) : [{ id: null, name: "Board", restricted: false }]);
	/** Only the board itself shows one as current (it floats there); other pages are not on a board. */
	const onBoard = $derived(place === "float");
	let boardsMenu = $state.raw<HTMLElement | null>(null);

	function openBoard(event: MouseEvent | null, id: string | null) {
		event?.preventDefault();
		if (onBoard) session.openSheet(id);
		else void goto(boardHref(id));
		// Picking a board in the drawer is going there: the drawer closes.
		if (place === "drawer") ontoggle(false);
	}

	async function newBoard() {
		const sheet = await session.sheets?.create(`Board ${(session.sheets?.items.length ?? 0) + 1}`);
		if (sheet) openBoard(null, sheet.id);
	}
	const toggleKeys = formatKeys("Mod+B");

	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containers);
	const projects = $derived(session.containerState);
	const closed = $derived(projects?.closed ?? []);
	const canEdit = $derived(session.canEdit);

	/** The project whose row menu is open, and the button it hangs from. */
	let menu = $state.raw<{ container: ContainerDto; anchor: HTMLElement } | null>(null);
	let closedOpen = $state(false);
	/** The project whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null);

	async function rename(container: ContainerDto, title: string) {
		renaming = null;
		if (!projects) return;
		if (!(await projects.rename(container.id, title))) session.toast(projects.error ?? "The project could not be renamed.", "error");
	}

	let query = $state("");
	const found = $derived(containers.filter((c) => !query.trim() || `${c.title} ${c.slug} ${c.repos.map((r) => r.branch).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase())));
	const groups = $derived(groupProjects(found));

	function toggleClosed() {
		closedOpen = !closedOpen;
		// Read again on opening: a project closed while this tab was not listening is still listed.
		if (closedOpen) void projects?.loadClosed();
	}

	/** Quick action: the agent stops, and the project is a draft again. */
	async function stop(container: ContainerDto) {
		if (!projects) return;
		if (await projects.stop(container.id)) session.toast(`Stopped the agent of "${container.title}", back to draft`);
		else session.toast(projects.error ?? "The agent could not be stopped.", "error");
	}

	/** Quick action: start the work on a draft, or go on with work the agent stopped short of. */
	async function start(container: ContainerDto) {
		if (!projects) return;
		if (!(await projects.start(container.id))) session.toast(projects.error ?? "The agent could not be started.", "error");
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

	// ── Several at once, and the merge queue ────────────────────────────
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
			// Picking a project in the drawer is going there: the drawer closes.
			if (place === "drawer") ontoggle(false);
		}
	}

	function askQueue(items: ContainerDto[], skipped = 0) {
		if (items.length === 0) session.toast("Only Done projects can be queued for merge.", "error");
		else queueing = { items, skipped };
	}

	async function queue(options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }) {
		if (!projects || !queueing) return;
		const items = queueing.items;
		const skipped = await projects.enqueueMerge(
			items.map((container) => container.id),
			options,
		);
		queueing = null;
		if (!skipped) return session.toast(projects.error ?? "The projects could not be queued.", "error");
		selection.clear();
		const queued = items.length - skipped.length;
		const left = skipped.length ? `. ${skipped.length} not queued: ${skipped[0]!.reason}` : "";
		session.toast(queued === 1 ? `Queued "${items.find((item) => !skipped.some((s) => s.containerId === item.id))?.title}" for merge${left}` : `Queued ${queued} projects for merge${left}`, queued ? undefined : "error");
	}

	async function dequeue(container: ContainerDto) {
		if (!projects) return;
		if (await projects.dequeueMerge(container.id)) session.toast(`Removed "${container.title}" from the merge queue`);
		else session.toast(projects.error ?? "It could not be removed from the merge queue.", "error");
	}

	async function retryMerge(container: ContainerDto) {
		if (!projects) return;
		if (await projects.retryMerge(container.id)) session.toast(`"${container.title}" is back in the merge queue`);
		else session.toast(projects.error ?? "It could not be queued again.", "error");
	}

	/** The projects the merge queue still works on (failed ones wait for Retry), and whether it is paused. */
	const inQueue = $derived(containers.filter((container) => container.mergeQueue && container.mergeQueue.state !== "failed"));
	const queuePaused = $derived(inQueue.some((container) => container.mergeQueue?.paused));

	async function pauseQueue(pause: boolean) {
		if (!projects) return;
		if (await (pause ? projects.pauseMergeQueue() : projects.resumeMergeQueue())) session.toast(pause ? "Merge queue paused" : "Merge queue resumed");
		else session.toast(projects.error ?? `The merge queue could not be ${pause ? "paused" : "resumed"}.`, "error");
	}

	async function reopen(container: ContainerDto) {
		if (!projects) return;
		if (await projects.reopen(container.id)) {
			session.toast(`Reopened "${container.title}"`);
			session.openContainer(container.id, container.slug);
		} else session.toast(projects.error ?? "The project could not be reopened.", "error");
	}
</script>

{#if !open}
	<!-- Collapsed: a rail with one status icon per project, named in its tooltip. -->
	<nav aria-label="Projects" class={["flex w-14 flex-none flex-col items-center gap-1 overflow-y-auto bg-surface py-2", place === "float" ? "rounded-panel border border-line shadow-overlay" : "border-r border-line"]} data-sidebar="left" data-projects-panel="rail">
		<IconButton label="Show projects" shortcut={toggleKeys} onclick={() => ontoggle(true)}><Icon name="panel-left" size={20} /></IconButton>
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		<span class="contents" data-rail-boards><IconButton label="Boards" onclick={(event) => (boardsMenu = boardsMenu ? null : (event.currentTarget as HTMLElement))}><Icon name="board" size={20} /></IconButton></span>
		<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
		{#each containers as container (container.id)}
			{@const status = projectStatus(container)}
			<a
				href="/{session.orgSlug}/w/{workspace.slug}/c/{container.slug}"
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
		{#if canEdit}
			<span class="my-1 h-px w-6 flex-none bg-line" aria-hidden="true"></span>
			<IconButton label="New project" onclick={newProject}><Icon name="plus" size={20} /></IconButton>
		{/if}
	</nav>
{:else}
<aside aria-label="Projects" class={["box-border flex min-h-0 flex-none flex-col overflow-hidden bg-surface", place === "drawer" ? "h-full w-full" : "w-[300px] max-w-[calc(100vw-24px)]", place === "float" ? "rounded-panel border border-line shadow-overlay" : place === "beside" && "border-r border-line"]} data-sidebar="left" data-projects-panel={place === "drawer" ? "drawer" : "open"}>
	<section class="flex max-h-[35%] flex-none flex-col border-b border-line pb-2" aria-labelledby="sidebar-boards" data-sidebar-section="boards">
		<div class="flex flex-none items-center gap-1 px-3 pb-1 pt-3">
			<h2 id="sidebar-boards" class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-h3 font-bold">Boards</h2>
			{#if canEdit}<IconButton label="New board" size={place === "drawer" ? 44 : 32} onclick={() => void newBoard()}><Icon name="plus" size={20} /></IconButton>{/if}
			{#if place === "drawer"}
				<IconButton label="Close projects" size={44} onclick={() => ontoggle(false)}><Icon name="close" size={20} /></IconButton>
			{:else}
				<IconButton label="Collapse" shortcut={toggleKeys} onclick={() => ontoggle(false)}><Icon name="panel-left" size={20} /></IconButton>
			{/if}
		</div>
		<ul class="m-0 flex min-h-0 list-none flex-col gap-0.5 overflow-y-auto p-0 px-2">
			{#each boards as board (board.id ?? "main")}
				{@const current = onBoard && session.sheetId === board.id}
				<li>
					<a
						href={boardHref(board.id)}
						class={["flex items-center gap-2 rounded-control px-2 text-body text-fg no-underline", place === "drawer" ? "min-h-11" : "min-h-9", current ? "bg-surface-active font-medium" : "hover:bg-surface-hover"]}
						aria-current={current ? "page" : undefined}
						data-board-item={board.id ?? "main"}
						onclick={(event) => openBoard(event, board.id)}
					>
						<Icon name={board.restricted ? "lock" : "board"} size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{board.name}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
	<div class="flex flex-none items-center gap-1 px-3 pb-2 pt-3">
		<h2 class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-h3 font-bold">Projects <span class="text-body font-normal text-fg-muted">{containers.length}</span></h2>
		{#if canEdit}<span data-new-project><IconButton label="New project" size={place === "drawer" ? 44 : 32} onclick={newProject}><Icon name="plus" size={20} /></IconButton></span>{/if}
	</div>
	{#if containers.length > 3}
		<label data-field="box" class="mx-3 mb-2 flex h-10 flex-none items-center gap-2 rounded-control border border-gray-9 bg-surface px-3">
			<Icon name="search" size={16} class="flex-none text-fg-muted" />
			<span class="sr-only">Find a project</span>
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none! placeholder:text-fg-muted" placeholder="Find a project" bind:value={query} />
		</label>
	{/if}

	<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3" data-sidebar-section="projects" data-open="true">
		{#each groups as entry (entry.group)}
			<section class="flex flex-col gap-1" aria-labelledby="projects-{entry.group}" data-project-group={entry.group}>
				<h3 id="projects-{entry.group}" class="m-0 px-2 text-small font-medium text-fg-muted">{GROUP_HEADING[entry.group]}</h3>
				{#each entry.items as container (container.id)}
					{@const progress = containerProgress(container)}
					{@const caption = workingCaption(container)}
					{@const starts = canEdit ? startLabel(container) : null}
					{@const busy = !!projects?.isBusy(container.id)}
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
			<p class="m-0 rounded-panel border border-dashed border-line-strong p-3 text-small text-fg-muted">
				{containers.length ? "No project matches." : "Select blocks on the board and choose Write spec to start a project, or press New project."}
			</p>
		{/each}

		{#if inQueue.length > 0}
			<!-- The workspace's merge queue at a glance, with the switch that stops it (and lets it carry on). -->
			<div class="flex flex-none items-center gap-2 rounded-panel border border-line bg-surface px-3 py-1.5" data-merge-queue-strip={queuePaused ? "paused" : "running"}>
				<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{#if queuePaused}<Status variant="plain" label="Merge queue paused" tone="warn" />{:else}Merge queue ({inQueue.length}){/if}</span>
				{#if canEdit}
					<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover disabled:opacity-60" disabled={!!projects?.busy?.startsWith("queue-")} data-merge-queue-toggle onclick={() => void pauseQueue(!queuePaused)}>{queuePaused ? "Resume" : "Pause"}</button>
				{/if}
			</div>
		{/if}
		{#if picked.length > 0}
			{@const notDone = picked.filter((container) => container.status !== "done").length}
			<!-- What can be done with the selected rows: for now, queue them for merge. -->
			<div class="flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2" data-selection-bar={picked.length}>
				<div class="flex items-center gap-2">
					<span class="min-w-0 flex-1 truncate text-small text-fg">{picked.length} selected</span>
					<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover" data-selection-clear onclick={() => selection.clear()}>Clear</button>
				</div>
				{#if notDone > 0}
					<span class="text-small text-fg-muted" data-selection-note>{notDone === picked.length ? "None of them is done: only Done projects can be queued." : `${notDone} ${notDone === 1 ? "is" : "are"} not done and ${notDone === 1 ? "is" : "are"} left out.`}</span>
				{/if}
				{#if canEdit}
					<button type="button" class="h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body font-medium text-fg hover:bg-surface-hover disabled:opacity-60" disabled={pickedDone.length === 0 || !!projects?.busy?.startsWith("queue:")} data-queue-selected onclick={() => askQueue(pickedDone, picked.length - pickedDone.length)}>Queue {pickedDone.length || ""} for merge</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if closed.length > 0}
		<div class="flex max-h-[45%] flex-none flex-col border-t border-line" data-sidebar-section="closed" data-open={closedOpen ? "true" : "false"}>
			<button type="button" class="flex min-h-11 flex-none items-center gap-2 border-none bg-transparent px-4 text-left text-body text-fg hover:bg-surface-hover" aria-expanded={closedOpen} data-closed-section={closedOpen ? "open" : "folded"} data-closed-count={closed.length} onclick={toggleClosed}>
				<Icon name="archive" size={16} class="text-fg-muted" /><span class="flex-1">Closed projects ({closed.length})</span><Icon name={closedOpen ? "chevron-down" : "chevron-right"} size={16} class="text-fg-muted" />
			</button>
			{#if closedOpen}
				<div class="flex min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-3">
					{#each closed as container (container.id)}
						<div class="flex flex-none flex-col" data-closed-row={container.slug}>
							<SidebarClosedRow
								title={container.title}
								closed={relativeTime(container.closedAt)}
								active={session.view === container.slug}
								busy={!!projects?.isBusy(container.id)}
								onselect={() => session.openContainer(container.id, container.slug)}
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
</aside>
{/if}

{#if boardsMenu && !open}
	<Menu anchor={boardsMenu} placement="right-start" width={240} label="Boards" onclose={() => (boardsMenu = null)}>
		{#each boards as board (board.id ?? "main")}
			<MenuItem checked={onBoard && session.sheetId === board.id} onselect={() => openBoard(null, board.id)}>{board.name}</MenuItem>
		{/each}
		{#if canEdit}
			<MenuDivider />
			<MenuItem onselect={() => void newBoard()}>New board</MenuItem>
		{/if}
	</Menu>
{/if}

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
		busy={!!projects?.busy?.startsWith("queue:")}
		onconfirm={(options) => void queue(options)}
		oncancel={() => (queueing = null)}
		onsettings={() => {
			queueing = null;
			void openSettings("general");
		}}
	/>
{/if}
