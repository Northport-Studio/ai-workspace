<script lang="ts">
	/*
	 * The left sidebar: the workspace canvas row, one row per project with its stage and what its agent is doing,
	 * and, folded away under them, the projects that were closed (each can be reopened, or deleted for good).
	 * ⌘/Ctrl- and Shift-click select several projects; with Done ones among them, a bar queues them for merge.
	 */
	import { Menu, MenuDivider, MenuItem, ResizeHandle, SidebarClosedRow, SidebarContainerRow, SidebarSectionLabel, SidebarSettingsRow, SidebarToggle, SidebarWorkspaceRow } from "@yard/shared/ui";
	import { containerProgress, statusCriteria, workingSteps, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import { queueCaption } from "#lib/container/merge-queue.ts";
	import { ProjectSelection } from "./project-selection.svelte.ts";
	import QueueMergeDialog from "./QueueMergeDialog.svelte";
	import FilesPanel from "#lib/files/FilesPanel.svelte";
	import { filesPanel } from "#lib/files/panel.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { SECTION_MIN, sidebarSections as sections, type SectionId } from "./sidebar-sections.svelte.ts";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** Width in px, or a CSS length when the sidebar lies over the canvas. */
		width: string;
		/** The workspace row was pressed: go to the workspace canvas. */
		onworkspace: () => void;
		/** The button at the top was pressed: the sidebar goes away. */
		onhide: () => void;
		/** "Settings" at the foot was pressed: the workspace settings dialog opens. */
		onsettings: () => void;
		/** The workspace settings dialog is open. */
		settingsOpen?: boolean;
	}

	let { session, width, onworkspace, onhide, onsettings, settingsOpen = false }: Props = $props();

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

	// ── Sections ────────────────────────────────────────────────────────
	const ORDER: readonly SectionId[] = ["projects", "closed", "files"];
	const LABELS: Record<SectionId, string> = { projects: "Projects", closed: "Closed", files: "Files" };
	/** The rows of an open section: they scroll, with the bar on the sidebar's edge. */
	const BODY = "-mx-[10px] flex min-h-0 flex-1 flex-col gap-[6px] overflow-y-auto overflow-x-hidden px-[10px] pb-[10px]";
	const panes = $state<Partial<Record<SectionId, HTMLElement>>>({});

	function isOpen(id: SectionId): boolean {
		return id === "projects" ? sections.projectsOpen : id === "closed" ? closed.length > 0 && closedOpen : filesPanel.open;
	}

	/** The nearest open section over this one: the one a drag of the line between them takes height from. */
	function openAbove(id: SectionId): SectionId | null {
		return (
			ORDER.slice(0, ORDER.indexOf(id))
				.reverse()
				.find((other) => isOpen(other)) ?? null
		);
	}

	/** A folded section is its header; the open ones share what is left by their sizes. */
	function sectionStyle(id: SectionId): string {
		return isOpen(id) ? `flex:${sections.sizes[id]} 1 0px;min-height:${SECTION_MIN}px` : "flex:none";
	}

	function heights(): Partial<Record<SectionId, number>> {
		const measured: Partial<Record<SectionId, number>> = {};
		for (const id of ORDER) if (isOpen(id) && panes[id]) measured[id] = panes[id].getBoundingClientRect().height;
		return measured;
	}

	function toggleClosed() {
		closedOpen = !closedOpen;
		// Read again on opening: a project closed while this tab was not listening is still listed.
		if (closedOpen) void projects?.loadClosed();
	}

	/** Quick action: the agent stops, and the project is a draft again. */
	async function stop(container: ContainerDto) {
		if (!projects) return;
		if (await projects.stop(container.id)) session.toast(`Stopped the agent of "${container.title}" · back to draft`);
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
		return container.status === "draft" ? "Work" : container.status === "ready" ? "Resume" : null;
	}

	/** "+ New project": the Create spec dialog, with the blocks selected on the canvas on screen (if any) as context. */
	function newProject() {
		const blocks = session.contextBlocks;
		session.createSpec(blocks, false, blocks.length > 0 ? (session.openContainerDto?.slug ?? null) : null);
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
		const left = skipped.length ? ` · ${skipped.length} not queued: ${skipped[0]!.reason}` : "";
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

<aside aria-label="Workspace and projects" class="box-border flex min-h-0 flex-none flex-col gap-[6px] overflow-y-auto overflow-x-hidden bg-bg-deep px-[10px] pt-[10px]" style="width:{width}" data-sidebar="left">
	<!-- The button is where "Show sidebar" appears once this is hidden, so one spot toggles it. -->
	<div class="flex flex-none items-center gap-[8px] pb-[2px]">
		<SidebarToggle side="left" label="Hide sidebar" open onclick={onhide} />
		<span class="truncate font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">WORKSPACE</span>
	</div>
	<div class="flex flex-none flex-col" data-workspace-row><SidebarWorkspaceRow name={workspace.name} blockCount={session.blockCount} active={session.view === "canvas"} onselect={onworkspace} /></div>

	<!-- The sections: every header stays on screen, the open ones share the height and scroll their own rows. -->
	<div class="flex min-h-0 flex-1 flex-col">
		<div class="flex min-w-0 flex-col" style={sectionStyle("projects")} data-sidebar-section="projects" data-open={sections.projectsOpen ? "true" : "false"} bind:this={panes.projects}>
			<div class="flex-none" data-projects-section>
				<SidebarSectionLabel label={`PROJECTS · ${containers.length}`} expanded={sections.projectsOpen} ontoggle={() => sections.toggleProjects()}>
					{#snippet trailing()}
						{#if canEdit}
							<!-- Whatever stage the open project is at: a new one can always be started here. -->
							<button type="button" aria-label="New project" title="New project: Create spec from the selected blocks, or from instructions alone" class="-mr-[4px] rounded-[4px] border-none bg-transparent px-[4px] py-[2px] font-mono text-[10px] font-medium tracking-[.06em] text-accent-text transition-colors duration-100 hover:bg-hover hover:text-fg" data-new-project onclick={newProject}>+ NEW</button>
						{/if}
					{/snippet}
				</SidebarSectionLabel>
			</div>
			{#if sections.projectsOpen}
				<div class={BODY}>
					{#each containers as container (container.id)}
						{@const progress = containerProgress(container)}
						{@const working = workingSteps(container)}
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
								caption={working.caption ?? progress?.current ?? undefined}
								steps={working.steps}
								live={working.live}
								{busy}
								selected={selection.has(container.id)}
								queue={queueCaption(container)}
								dropId={container.id}
								onselect={(event) => rowClick(container, event)}
								onstop={canEdit && container.status === "ready" && container.agentState === "running" ? () => void stop(container) : undefined}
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
					{:else}
						<div class="mx-[6px] my-[4px] flex-none rounded-[8px] border border-dashed border-line-2 p-[11px] text-[12px] leading-[1.5] text-fg-4">"Create spec" on the canvas starts a project for a task. Select blocks first to use only those as context.</div>
					{/each}
				</div>
				{#if inQueue.length > 0}
					<!-- The workspace's merge queue at a glance, with the switch that stops it (and lets it carry on). -->
					<div class="mb-[6px] flex flex-none items-center gap-[8px] rounded-[9px] border px-[10px] py-[6px] {queuePaused ? 'border-amber/40 bg-surface-2' : 'border-line-2 bg-surface'}" data-merge-queue-strip={queuePaused ? "paused" : "running"}>
						<span class="min-w-0 flex-1 truncate font-mono text-[11px] {queuePaused ? 'text-amber' : 'text-fg-3'}">{queuePaused ? "Merge queue paused" : `Merge queue · ${inQueue.length}`}</span>
						{#if canEdit}
							<button
								type="button"
								class="-mr-[4px] rounded-[5px] border-none bg-transparent px-[6px] py-[2px] text-[11.5px] text-fg-3 hover:bg-hover hover:text-fg disabled:opacity-45"
								disabled={!!projects?.busy?.startsWith("queue-")}
								data-merge-queue-toggle
								onclick={() => void pauseQueue(!queuePaused)}>{queuePaused ? "Resume" : "Pause"}</button
							>
						{/if}
					</div>
				{/if}
				{#if picked.length > 0}
					{@const notDone = picked.filter((container) => container.status !== "done").length}
					<!-- What can be done with the selected rows: for now, queue them for merge. -->
					<div class="mb-[8px] flex flex-none flex-col gap-[7px] rounded-[9px] border border-accent/40 bg-surface-2 px-[10px] py-[8px]" data-selection-bar={picked.length}>
						<div class="flex items-center gap-[8px]">
							<span class="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-2">{picked.length} selected</span>
							<button type="button" class="-mr-[4px] rounded-[5px] border-none bg-transparent px-[6px] py-[2px] text-[11.5px] text-fg-4 hover:bg-hover hover:text-fg" data-selection-clear onclick={() => selection.clear()}>Clear</button>
						</div>
						{#if notDone > 0}
							<span class="text-[11px] leading-[1.4] text-fg-4" data-selection-note>{notDone === picked.length ? "None of them is done: only Done projects can be queued." : `${notDone} ${notDone === 1 ? "is" : "are"} not done and ${notDone === 1 ? "is" : "are"} left out.`}</span>
						{/if}
						{#if canEdit}
							<button
								type="button"
								class="w-full rounded-[6px] border-none bg-fg px-[9px] py-[6px] text-[12px] font-semibold text-bg hover:brightness-95 disabled:opacity-45"
								disabled={pickedDone.length === 0 || !!projects?.busy?.startsWith("queue:")}
								data-queue-selected
								onclick={() => askQueue(pickedDone, picked.length - pickedDone.length)}>Queue {pickedDone.length || ""} for merge</button
							>
						{/if}
					</div>
				{/if}
			{/if}
		</div>

		{#if closed.length > 0}
			<div class="flex min-w-0 flex-col" style={sectionStyle("closed")} data-sidebar-section="closed" data-open={closedOpen ? "true" : "false"} bind:this={panes.closed}>
				{@render divider("closed")}
				<div class="flex-none" data-closed-section={closedOpen ? "open" : "folded"} data-closed-count={closed.length}>
					<SidebarSectionLabel label={`CLOSED · ${closed.length}`} expanded={closedOpen} ontoggle={toggleClosed} />
				</div>
				{#if closedOpen}
					<div class={BODY}>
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
						<button type="button" class="mx-[6px] flex-none self-start rounded-[5px] border-none bg-transparent px-[4px] py-[2px] font-mono text-[10px] text-fg-5 transition-colors duration-100 hover:text-fg-2" data-closed-manage onclick={() => openSettings("projects")}>Manage…</button>
					</div>
				{/if}
			</div>
		{/if}

		<!-- The files of the canvas on screen (files brief): the workspace home, or the open project's directory. -->
		<div class="flex min-w-0 flex-col" style={sectionStyle("files")} data-sidebar-section="files" data-open={filesPanel.open ? "true" : "false"} bind:this={panes.files}>
			{@render divider("files")}
			<FilesPanel {session} />
		</div>
	</div>

	<!-- The foot: stays put under the sections, whatever they scroll. Viewers get it too: the dialog shows them its read-only view. -->
	<div class="-mx-[10px] flex flex-none flex-col border-t border-line-faint px-[6px] py-[6px]" data-sidebar-footer>
		<SidebarSettingsRow active={settingsOpen} onselect={onsettings} />
	</div>
</aside>

<!-- The line over a section: a handle when the section and one above it are open (the drag moves height between the two), a hairline otherwise. -->
{#snippet divider(id: SectionId)}
	{@const above = openAbove(id)}
	<div class="-mx-[10px] flex-none">
		{#if above && isOpen(id)}
			<ResizeHandle direction="vertical" side="left" label={`Resize ${LABELS[above]} and ${LABELS[id]}`} ondragstart={() => sections.startResize(above, id, heights())} ondrag={(delta) => sections.resize(delta)} ondragend={() => sections.endResize()} />
		{:else}
			<div class="border-t border-line-faint"></div>
		{/if}
	</div>
{/snippet}

{#if menu}
	{@const target = menu.container}
	<Menu anchor={menu.anchor} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem onselect={() => (renaming = target.id)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on canvas" : "Add chat log to canvas"}</MenuItem>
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
