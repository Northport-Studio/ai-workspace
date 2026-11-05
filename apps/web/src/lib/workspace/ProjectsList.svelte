<script lang="ts">
	import { DragHandle, resourceDrag } from "@yard/shared/ui";
	/*
	 * Every open project of the workspace, grouped by what it needs, with the merge queue and the done ones under
	 * them: the body of the Projects page, and the projects unfolded under the sidebar's Projects row (`in="sidebar"`:
	 * compact rows, a status icon and dot, their state in a card on hover or behind ⓘ on touch, then "All projects").
	 * ⌘/Ctrl- and Shift-click select several; a bar under them acts on them at once (queue, push, open PRs, start, stop, close).
	 */
	import { untrack } from "svelte";
	import { allPrsMerged, Button, Icon, Menu, MenuDivider, MenuItem, ProjectStateCard, SelectionBar, Sheet, ResourceRow, BulkMenu, SidebarContainerRow, Status, worktreePrs, type IconName, type MenuPoint, type StatusTone, EmptyState } from "@yard/shared/ui";
	import { queueCaption, queueEntries, queueFolded, rememberQueueFold } from "#lib/container/merge-queue.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { agentAtWork, backgroundCaption, containerProgress, statusCriteria, statusShip, testCaption, testsFailing } from "#lib/container/progress.ts";
	import { workingCaption } from "#lib/container/working-steps.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { projectState } from "./project-card.ts";
	import { GROUP_HEADING, groupProjects, projectStatus, SIDEBAR_HEADING, type ProjectGroup } from "./project-groups.ts";
	import { Selection } from "./selection.svelte.ts";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions, ProjectBulk, queueable } from "./project-bulk.svelte.ts";
	import { relativeTime } from "./time.ts";
	import { actsOnSelection } from "./selection-menu.ts";

	interface Props {
		session: WorkspaceSession;
		/** Where it is shown: the Projects `page`, or the `sidebar`'s tree, under its Projects row. */
		in?: "page" | "sidebar";
		/** The sidebar is a drawer: rows are 44px. */
		roomy?: boolean;
		/** A project was opened from the list (a drawer closes). */
		onopen?: () => void;
		/** The closed projects are shown unfolded (the sidebar's "Closed projects" link). */
		showClosed?: boolean;
		/** The merge queue is shown unfolded and scrolled into view (the sidebar's "Merge queue" link). */
		showQueue?: boolean;
	}

	let { session, in: where = "page", roomy = false, onopen, showClosed = false, showQueue = false }: Props = $props();
	const sidebar = $derived(where === "sidebar");
	/** The sidebar lists projects as compact rows, their state in a card on hover; the page keeps the full rows. */
	const compact = $derived(sidebar);
	/** The project whose state a touch screen shows in a sheet (ⓘ). */
	let stateOf = $state<string | null>(null);
	/** A compact row's status as an icon: waiting on you, working, ready. */
	const ROW_ICON: Record<ProjectGroup, { name: IconName; spin?: boolean; tone?: StatusTone }> = { needs_you: { name: "chat", tone: "warn" }, running: { name: "loader", spin: true }, review: { name: "pull-request" }, drafts: { name: "file-text" } };

	/**
	 * The sidebar row's few words on where a project stands: the stage it is at before its work is done (Draft,
	 * Stopped), and, once done, where its branches stand on the way to merged (Ready to push, Ready for PR, PR open,
	 * Ready to merge, Merged). Working and waiting projects say it with their icon and caption, so they get none.
	 */
	function stateNote(container: ContainerDto): string | null {
		const { kind, label } = projectStatus(container);
		return kind === "draft" || kind === "stopped" || kind === "done" || kind === "done_open" || kind === "merged" ? label : null;
	}

	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containers);
	const store = $derived(session.containerState);
	const closed = $derived(store?.closed ?? []);
	const stateContainer = $derived(stateOf ? containers.find((container) => container.id === stateOf) : undefined);
	const canEdit = $derived(session.canEdit);

	// ── Projects ────────────────────────────────────────────────────────
	/** The project whose row menu is open, and the button it hangs from. */
	let menu = $state.raw<{ container: ContainerDto; anchor: HTMLElement; point?: MenuPoint } | null>(null);
	let closedOpen = $state(false);
	/** Unfolded unless this viewer folded it. */
	let queueOpen = $state(!queueFolded());
	/** The project whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null);

	async function rename(container: ContainerDto, title: string) {
		renaming = null;
		if (!store) return;
		if (!(await store.rename(container.id, title))) session.toast(store.error ?? "The project could not be renamed.", "error");
	}

	let query = $state("");
	const found = $derived(containers.filter((c) => !query.trim() || `${c.title} ${c.slug} ${c.repos.map((r) => r.branch).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase())));
	const groups = $derived(groupProjects(found, session.projectOrder));

	function toggleClosed() {
		closedOpen = !closedOpen;
		// Read again on opening: a project closed while this tab was not listening is still listed.
		if (closedOpen) void store?.loadClosed();
	}
	$effect(() => {
		if (showClosed && !untrack(() => closedOpen)) untrack(toggleClosed);
	});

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

	// Several at once, and the merge queue.
	const selection = new Selection();
	const bulk = $derived(new ProjectBulk(session, selection));
	/** The rows as they are shown (by group, newest first), which a Shift-click range follows. */
	const order = $derived(groups.flatMap((entry) => entry.items.map((container) => container.id)));
	const all = $derived(groupProjects(containers).flatMap((entry) => entry.items.map((container) => container.id)));
	$effect(() => selection.prune(all));
	const picked = $derived(selection.ordered(all).map((id) => containers.find((container) => container.id === id)!));

	/**
	 * A plain click opens the project; with ⌘/Ctrl it is added to (or taken from) the selection, with Shift the rows
	 * between. The open project is where a selection starts: it is selected along with the first row picked.
	 */
	function rowClick(container: ContainerDto, event: MouseEvent) {
		const open = session.openContainerDto?.id ?? null;
		if (event.metaKey || event.ctrlKey) selection.toggle(container.id, order, open);
		else if (event.shiftKey) selection.range(order, container.id, open);
		else {
			selection.clear();
			session.openContainer(container.id, container.slug);
			onopen?.();
		}
	}

	/** "Queue for merge" in a row's menu: the same confirm the selection bar asks. */
	function askQueue(container: ContainerDto) {
		if (!queueable(container)) session.toast("Only Done projects can be queued for merge.", "error");
		else bulk.ask("queue", [container]);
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

	/** The merge queue as it will merge: the projects it still works on by their place, then the failed ones waiting for Retry. */
	const queue = $derived(queueEntries(containers));
	/** The ones it still works on (what its count says), and whether it is paused. */
	const inQueue = $derived(queue.filter((entry) => !entry.failed));
	const queuePaused = $derived(inQueue.some((entry) => entry.paused));
	const QUEUE_TONE = { accent: "neutral", amber: "warn", red: "danger" } as const;

	function foldQueue() {
		queueOpen = !queueOpen;
		rememberQueueFold(!queueOpen);
	}

	let queueStrip = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!showQueue || !queueStrip) return;
		untrack(() => {
			queueOpen = true;
			rememberQueueFold(false);
			queueStrip?.scrollIntoView({ block: "nearest" });
		});
	});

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

	const FOLD = "flex min-h-9 min-w-0 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-body text-fg hover:bg-surface-hover max-sm:min-h-11";
</script>

<div class={["flex min-w-0 flex-col", sidebar ? "gap-0.5" : "gap-3"]} {...{ [sidebar ? "data-nav-projects" : "data-projects-list"]: "" }}>
	{#if queue.length > 0 && !sidebar}
		<!-- The workspace's merge queue first, unfolded unless folded: the projects it holds in the order it merges them, then the failed ones, and the switch that stops it. -->
		<div bind:this={queueStrip} class="flex flex-none scroll-mt-4 flex-col" data-merge-queue-strip={queuePaused ? "paused" : "running"} data-merge-queue-count={inQueue.length}>
			<div class="flex items-center gap-1">
				<button type="button" class={[FOLD, "flex-1"]} aria-expanded={queueOpen} aria-controls="merge-queue-list" data-merge-queue-fold onclick={foldQueue}>
					<Icon name={queueOpen ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />
					<span class="flex min-w-0 flex-1">{#if queuePaused}<Status variant="plain" label="Merge queue paused" tone="warn" class="min-w-0 shrink" />{:else}<span class="truncate">Merge queue</span>{/if}</span>
					<span class="flex-none text-small text-fg-muted">{inQueue.length}</span>
				</button>
				{#if canEdit && inQueue.length > 0}
					<button type="button" class="min-h-8 flex-none rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11" disabled={!!store?.busy?.startsWith("queue-")} data-merge-queue-toggle onclick={() => void pauseQueue(!queuePaused)}>{queuePaused ? "Resume" : "Pause"}</button>
				{/if}
			</div>
			{#if queueOpen}
				<ol id="merge-queue-list" class="m-0 flex list-none flex-col p-0 pl-6" aria-label={`Merge queue, ${inQueue.length} ${inQueue.length === 1 ? "project" : "projects"}${queue.length > inQueue.length ? `, ${queue.length - inQueue.length} failed` : ""}`} data-merge-queue-list>
					{#each queue as entry (entry.container.id)}
						{@const container = entry.container}
						<li class="flex min-h-9 min-w-0 items-center gap-2 px-2 text-small max-sm:min-h-11" data-merge-queue-item={container.slug} data-merge-queue-position={entry.position ?? undefined} data-merge-queue-failed={entry.failed || undefined}>
							<span class="w-5 flex-none text-right tabular-nums text-fg-muted" aria-hidden={entry.failed || undefined}>{entry.position ?? "–"}</span>
							<button type="button" class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-fg hover:underline" title={container.title} onclick={() => { session.openContainer(container.id, container.slug); onopen?.(); }}>{container.title}</button>
							{#if entry.caption}<Status variant="plain" tone={QUEUE_TONE[entry.caption.tone]} label={entry.caption.label} class="min-w-0 flex-none" />{/if}
							{#if entry.failed && canEdit}
								<button type="button" class="min-h-8 flex-none rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11" disabled={!!store?.isBusy(container.id)} data-merge-queue-retry onclick={() => void retryMerge(container)}>Retry</button>
								<button type="button" class="min-h-8 flex-none rounded-control border-none bg-transparent px-2 text-small text-fg-muted hover:bg-surface-hover hover:text-fg disabled:opacity-60 max-sm:min-h-11" disabled={!!store?.isBusy(container.id)} data-merge-queue-remove onclick={() => void dequeue(container)}>Remove</button>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</div>
	{/if}

	{#if containers.length > 3 && !sidebar}
		<label data-field="box" class="mb-1 flex h-9 flex-none items-center gap-2 rounded-control border border-gray-9 bg-surface px-2.5 max-sm:h-11">
			<Icon name="search" size={16} class="flex-none text-fg-muted" />
			<span class="sr-only">Find a project</span>
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none! placeholder:text-fg-muted" placeholder="Find a project" bind:value={query} />
		</label>
	{/if}
	{#each groups as entry (entry.group)}
		<section class={["flex flex-none flex-col", compact ? "gap-px" : "gap-1"]} aria-labelledby="{where}-projects-{entry.group}" data-project-group={entry.group}>
			{#if sidebar}
				<h3 id="{where}-projects-{entry.group}" class={["m-0 flex items-center pr-2 text-small font-normal text-fg-muted", roomy ? "min-h-11 pl-[52px]" : "min-h-7 pl-[38px]"]}>{SIDEBAR_HEADING[entry.group]}</h3>
			{:else}
				<h3 id="{where}-projects-{entry.group}" class="m-0 px-2 pt-1 text-small font-normal text-fg-muted">{GROUP_HEADING[entry.group]}</h3>
			{/if}
			{#each entry.items as container (container.id)}
				{@const progress = containerProgress(container)}
				{@const caption = workingCaption(container)}
				{@const starts = canEdit ? startLabel(container) : null}
				{@const busy = !!store?.isBusy(container.id)}
				<div class={["group relative flex flex-none flex-col", !sidebar && "cursor-grab"]} {...sidebar ? {} : resourceDrag({ kind: "project", id: container.id, label: container.title || container.slug })} {...{ [sidebar ? "data-nav-project" : "data-container-row"]: container.slug }} data-selected={selection.has(container.id) || undefined} data-merge-queue-state={container.mergeQueue?.state} data-status={container.status} data-agent={container.agentState} data-progress={progress?.percent} data-progress-active={progress?.active} data-progress-source={progress?.source} data-progress-blocked={progress?.blocked || undefined}>
					{#if !sidebar}<DragHandle />{/if}
					<SidebarContainerRow
						{roomy}
						inset={sidebar ? (roomy ? 48 : 34) : undefined}
						icon={sidebar ? (projectStatus(container).kind === "merged" ? { name: "check-circle", tone: "ok" } : ROW_ICON[entry.group]) : null}
						note={sidebar ? (queueCaption(container)?.label ?? stateNote(container)) : null}
						card={sidebar ? stateCard : undefined}
						oninfo={sidebar ? () => (stateOf = container.id) : undefined}
						title={container.title}
						status={container.status}
						direct={container.flow === "direct"}
						settingUp={!!container.setup}
						agentState={container.agentState}
						criteria={statusCriteria(container)}
						ship={statusShip(container)}
						prs={worktreePrs(container.repos)}
						statusTitle={container.agentState === "error" ? (container.error ?? undefined) : undefined}
						additions={container.additions}
						deletions={container.deletions}
						active={session.view === container.slug}
						{progress}
						blocked={progress?.blocked}
						caption={(agentAtWork(container) ? testCaption(container) : null) ?? backgroundCaption(container) ?? caption ?? progress?.current ?? undefined}
						failing={agentAtWork(container) && testsFailing(container)}
						{busy}
						{compact}
						selected={selection.has(container.id)}
						queue={queueCaption(container)}
						dropId={container.id}
						onselect={(event) => rowClick(container, event)}
						onstop={!sidebar && canEdit && (container.status === "ready" || container.status === "draft") && (container.agentState === "running" || container.agentState === "background") ? () => void stop(container) : undefined}
						onstart={starts && !sidebar ? () => void start(container) : undefined}
						startLabel={starts ?? undefined}
						onclose={canEdit && !sidebar ? () => session.closeContainer(container.id, container.slug) : undefined}
						renaming={renaming === container.id}
						onrename={(title) => void rename(container, title)}
						onrenamecancel={() => (renaming = null)}
						renameHint={`The folder and branch keep the name ${container.slug}`}
						onmenu={canEdit ? (anchor, point) => (menu = menu?.container.id === container.id && !point ? null : { container, anchor, point }) : undefined}
					/>
					{#snippet stateCard()}
						<ProjectStateCard {...projectState(container)} onopen={() => (session.openContainer(container.id, container.slug), onopen?.())} />
					{/snippet}
				</div>
			{/each}
		</section>
	{:else}
		<EmptyState class={sidebar ? "mt-2" : ""} data={{ "data-projects-empty": "" }}>{containers.length ? "No project matches." : "No open project. Say what you want on Home, or select blocks on a canvas, and a project starts from it."}</EmptyState>
	{/each}

	{#if picked.length > 0}
		<SelectionBar label="Selected projects" class={sidebar ? "mt-3" : ""} count={picked.length} actions={canEdit ? bulkActions(picked) : []} running={bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => bulk.ask(id, picked)} onclear={() => selection.clear()} />
	{/if}

	{#if sidebar && containers.length}
		<a href="/{session.orgSlug}/w/{workspace.slug}/projects" class={["flex items-center gap-2 rounded-control pr-2 text-small text-fg-muted no-underline hover:bg-surface-hover hover:text-fg", roomy ? "min-h-11 pl-[48px]" : "min-h-8 pl-[34px]"]} data-nav-all-projects onclick={() => onopen?.()}>
			<Icon name="layers" size={14} class="flex-none" />
			<span class="min-w-0 flex-1 truncate">All projects</span>
			<span class="flex-none">{containers.length}</span>
		</a>
	{/if}

	{#if closed.length > 0 && !sidebar}
		<!-- Finished and closed projects, folded: "Done, 12". -->
		<div class={["flex flex-none flex-col", sidebar && inQueue.length === 0 && "mt-3"]} data-sidebar-section="closed" data-open={closedOpen ? "true" : "false"}>
			<button type="button" class={[FOLD, "w-full flex-none"]} aria-expanded={closedOpen} data-closed-section={closedOpen ? "open" : "folded"} data-closed-count={closed.length} onclick={toggleClosed}>
				<Icon name={closedOpen ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />
				<span class="min-w-0 flex-1 truncate">Done</span>
				<span class="flex-none text-small text-fg-muted">{closed.length}</span>
			</button>
			{#if closedOpen}
				<div class="flex flex-col gap-1 pl-2">
					{#each closed as container (container.id)}
						<div class="flex flex-none flex-col" data-closed-row={container.slug}>
							<ResourceRow
								label={container.title}
								meta={container.closedAt ? relativeTime(container.closedAt) : undefined}
								status={store?.isBusy(container.id) ? { label: "Working on it", tone: "info" } : undefined}
								muted
								selected={session.view === container.slug}
								onopen={() => session.openContainer(container.id, container.slug)}
							>
								{#snippet trailing()}
									{#if allPrsMerged(worktreePrs(container.repos))}<span class="text-small text-ok-text" data-closed-merged>Merged</span>{/if}
								{/snippet}
								{#snippet below()}
									{#if canEdit}
										<div class="-ml-1.5 flex items-center gap-0.5 text-small">
											<button type="button" disabled={store?.isBusy(container.id)} class="min-h-6 rounded-control border-none bg-transparent px-1.5 text-small text-accent-text transition-colors duration-150 hover:bg-surface-hover disabled:opacity-60" onclick={() => void reopen(container)}>Reopen</button>
											<button type="button" disabled={store?.isBusy(container.id)} class="min-h-6 rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted transition-colors duration-150 hover:bg-danger-bg hover:text-danger-text disabled:opacity-60" onclick={() => session.deleteContainer(container.id, container.slug)}>Delete forever</button>
										</div>
									{/if}
								{/snippet}
							</ResourceRow>
						</div>
					{/each}
					<!-- Sizes, "Delete all" and the rest live in the workspace settings. -->
					<button type="button" class="min-h-8 flex-none self-start rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover" data-closed-manage onclick={() => openSettings("projects")}>Manage closed projects</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

{#if menu && canEdit && actsOnSelection(menu.container.id, { ids: picked.map((container) => container.id), actionable: bulkActions(picked).length > 0 })}
	<!-- A row of a selection of several: what the selection bar does, where the pointer is. -->
	<BulkMenu anchor={menu.anchor} point={menu.point} count={picked.length} text={`${picked.length} projects selected`} label={`Actions for ${picked.length} selected projects`} actions={bulkActions(picked)} running={bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => bulk.ask(id, picked)} ondeselect={() => menu && selection.toggle(menu.container.id)} onclear={() => selection.clear()} onclose={() => (menu = null)} />
{:else if menu}
	{@const target = menu.container}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem onselect={() => void copyText(new URL(session.containerHref(target.slug), window.location.origin).href).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error"))}>Copy link</MenuItem>
		<MenuItem onselect={() => (renaming = target.id)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</MenuItem>
		{#if target.status === "done" && !target.mergeQueue}
			<MenuItem onselect={() => askQueue(target)}>Queue for merge</MenuItem>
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

{#if stateContainer}
	{@const running = stateContainer.agentState === "running" || stateContainer.agentState === "background"}
	<Sheet title={stateContainer.title} bare placement="bottom" data={{ "data-project-state-sheet": stateContainer.slug }} onclose={() => (stateOf = null)}>
		<ProjectStateCard {...projectState(stateContainer)} />
		{#snippet footer()}
			{#if running && canEdit}<Button variant="secondary" disabled={!!store?.isBusy(stateContainer.id)} onclick={() => void stop(stateContainer)}><Icon name="stop" size={16} />Stop</Button>{/if}
			<Button variant="primary" class="flex-1" onclick={() => ((stateOf = null), session.openContainer(stateContainer.id, stateContainer.slug), onopen?.())}>Open the project<Icon name="chevron-right" size={16} /></Button>
		{/snippet}
	</Sheet>
{/if}

<ProjectBulkDialogs {bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => void openSettings("general")} />
