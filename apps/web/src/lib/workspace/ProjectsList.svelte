<script lang="ts">
	/*
	 * The body of the Projects page: the merge queue, then every open project in one table grouped by what it needs
	 * (Needs you, Working, Ready to review, Ready to ship, Merged, Stopped, Draft), or by repository, or not at all; Open, Mine and Closed above it.
	 * A row opens its project on a press; its box, ⌘/Ctrl- or Shift-click, X or Space pick it, and the bar at the
	 * bottom acts on what is picked (merge, push, open PRs, start, stop, close). A row's ⋯ (or a right-click) has the
	 * rest: rename, copy link, the chat log, the queue, start or stop, close and delete.
	 */
	import { allPrsMerged, BulkMenu, Button, cx, Icon, IconButton, ListRow, ListTable, ListTableGroup, Menu, MenuDivider, MenuItem, resourceDrag, SelectionBar, Status, worktreePrs, type ListItem, type MenuPoint } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { ordinal, queueCaption, queueEntries, queueFolded, rememberQueueFold } from "#lib/container/merge-queue.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { agentAtWork, backgroundCaption, containerProgress, testCaption, testsFailing, type ContainerProgress } from "#lib/container/progress.ts";
	import { progressText } from "@yard/shared/ui/container/plan-bar.ts";
	import { workingCaption } from "#lib/container/working-steps.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { pageState, pageWhere } from "./project-groups.ts";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import ProjectHoverCard from "./ProjectHoverCard.svelte";
	import { queueable } from "./project-bulk.svelte.ts";
	import { agentOf, GROUP_BY_LABEL, repoOf, shortWhen, type ProjectRowGroup, type ProjectsGroupBy, type ProjectsPage, type ProjectsShow } from "./projects-page.svelte.ts";

	import { actsOnSelection } from "./selection-menu.ts";

	interface Props {
		session: WorkspaceSession;
		page: ProjectsPage;
		/** The merge queue is shown unfolded and scrolled into view (the sidebar's "Merge queue" link). */
		showQueue?: boolean;
		/** The Ready to merge group is scrolled into view (the sidebar's "Ready to merge" link). */
		showReady?: boolean;
		/** "New project": left out for a viewer. */
		onnew?: () => void;
	}

	let { session, page: list, showQueue = false, showReady = false, onnew }: Props = $props();

	// The Repository column shows only when a listed project has one: a column of "None" says nothing.
	const withRepo = $derived(list.found.some((container) => !!repoOf(container)));
	const COLUMNS = $derived(withRepo ? "minmax(0,1fr) 170px 150px 120px 96px 96px" : "minmax(0,1fr) 170px 150px 96px 96px");
	const CLOSED_COLUMNS = $derived(withRepo ? "minmax(0,1fr) 150px 120px 160px" : "minmax(0,1fr) 120px 160px");
	const SHORTCUTS = "Select with X, a range with Shift, all with ⌘A";
	/** A group lists this many rows before "Show N more". */
	const GROUP_ROWS = 10;

	const workspace = $derived(session.workspace!);
	const store = $derived(session.containerState);
	const canEdit = $derived(session.canEdit);
	const selected = $derived(list.selection.set);
	const byId = $derived(new Map([...list.containers, ...list.closed].map((c) => [c.id, c])));

	/** The project whose row menu is open, and where. */
	let menu = $state.raw<{ container: ContainerDto; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the row menu that is open
	let filterAt = $state<HTMLElement | null>(null); // ui-state: the filter menu is open, hanging from this element
	let groupAt = $state<HTMLElement | null>(null); // ui-state: the group menu is open, hanging from this element
	/** Unfolded unless this viewer folded it. */
	let queueOpen = $state(!queueFolded()); // ui-state: the merge queue is unfolded
	/** The project whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null); // ui-state: the row being renamed

	// ── The hover card: a project's state under its name, as the sidebar shows it beside its row ──
	/** The project whose card shows, and the name it hangs under. */
	let peek = $state.raw<{ id: string; anchor: HTMLElement } | null>(null); // ui-state: the hover card that shows
	let peekTimer: ReturnType<typeof setTimeout> | undefined;
	/** Touch screens have no hover: a tap opens the project. */
	const canHover = () => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
	function showPeek(container: ContainerDto, anchor: HTMLElement, now = false) {
		clearTimeout(peekTimer);
		if (now) peek = { id: container.id, anchor };
		else if (canHover()) peekTimer = setTimeout(() => (peek = { id: container.id, anchor }), 450);
	}
	function hidePeek() {
		clearTimeout(peekTimer);
		peek = null;
	}
	$effect(() => {
		if (menu || renaming) untrack(hidePeek);
	});
	$effect(() => () => clearTimeout(peekTimer));

	async function rename(container: ContainerDto, title: string) {
		renaming = null;
		if (!store || !title.trim() || title.trim() === container.title) return;
		if (!(await store.rename(container.id, title.trim()))) session.toast(store.error ?? "The project could not be renamed.", "error");
	}

	async function stop(container: ContainerDto) {
		if (!store) return;
		if (await store.stop(container.id)) session.toast(`Stopped the agent of "${container.title}", back to draft`);
		else session.toast(store.error ?? "The agent could not be stopped.", "error");
	}

	async function start(container: ContainerDto) {
		if (!store) return;
		if (!(await store.start(container.id))) session.toast(store.error ?? "The agent could not be started.", "error");
	}

	/** What starting would be for this project right now; null when it is not the next step. */
	function startLabel(container: ContainerDto): string | null {
		if (container.agentState === "running" || container.agentState === "awaiting_input") return null;
		return container.status === "draft" ? "Start work" : container.status === "ready" ? "Resume" : null;
	}

	const stoppable = (container: ContainerDto) => (container.status === "ready" || container.status === "draft") && (container.agentState === "running" || container.agentState === "background");

	/** A plain click opens the project; with ⌘/Ctrl it is picked (or dropped), with Shift the rows between. */
	function rowClick(container: ContainerDto, event: MouseEvent) {
		if ((event.target as Element).closest("input")) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey) {
			event.preventDefault();
			list.pick(container, event.shiftKey);
		} else if ((event.target as Element).closest("[data-project-open]")) {
			list.selection.clear();
			session.openContainer(container.id, container.slug);
		}
	}

	function askQueue(container: ContainerDto) {
		if (!queueable(container)) session.toast("Only Done projects can be queued for merge.", "error");
		else list.bulk.ask("queue", [container]);
	}

	/** "I'm happy with this": the project leaves the active lists for Ready to merge, or comes back to review. */
	async function markReady(container: ContainerDto, ready: boolean) {
		if (!store) return;
		if (await store.setReadyToMerge(container.id, ready)) session.toast(ready ? `"${container.title}" is ready to merge` : `"${container.title}" is back in Ready to review`);
		else session.toast(store.error ?? (ready ? "It could not be marked ready to merge." : "It could not be put back."), "error");
	}

	/** Ready to merge's projects that are not in the queue yet (a failed one is retried), in the order they are listed. */
	const readyItems = (group: ProjectRowGroup) => group.items.filter(queueable);

	// Once its group is drawn: its head, since the group itself is laid out as `contents`.
	const hasReady = $derived(list.groups.some((group) => group.id === "merge"));
	$effect(() => {
		if (showReady && hasReady) untrack(() => document.querySelector('[data-project-group="merge"] [data-list-group-head]')?.scrollIntoView({ block: "nearest" }));
	});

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

	async function reopen(container: ContainerDto) {
		if (!store) return;
		if (await store.reopen(container.id)) {
			session.toast(`Reopened "${container.title}"`);
			session.openContainer(container.id, container.slug);
		} else session.toast(store.error ?? "The project could not be reopened.", "error");
	}

	// ── The merge queue ─────────────────────────────────────────────────
	const queue = $derived(queueEntries(list.containers));
	const inQueue = $derived(queue.filter((entry) => !entry.failed));
	const queuePaused = $derived(inQueue.some((entry) => entry.paused));
	const QUEUE_TONE = { accent: "neutral", amber: "warn", red: "danger" } as const;
	/** A row's place in the merge queue: "Queued 2nd" while it waits, else what the queue does with it now. */
	function rowQueue(container: ContainerDto) {
		const caption = queueCaption(container);
		const place = container.mergeQueue;
		return caption && place?.state === "queued" && !place.paused ? { ...caption, label: `Queued ${ordinal(place.position)}` } : caption;
	}
	const WHERE_TONE = { muted: "text-(--text-2)", warn: "text-warn-text", danger: "text-danger-text" } as const;

	function foldQueue() {
		queueOpen = !queueOpen;
		rememberQueueFold(!queueOpen);
	}

	let queueStrip = $state<HTMLElement | null>(null); // ui-state: the queue strip's element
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

	/** What the row says it is doing, under its name: the test run, the background work, the step. */
	function caption(container: ContainerDto): string | null {
		return (agentAtWork(container) ? testCaption(container) : null) ?? backgroundCaption(container) ?? workingCaption(container) ?? containerProgress(container)?.current ?? null;
	}
	/** How far it is, in the numbers its project page counts: "2/4 steps done", "2/3 criteria done". */
	const progressUnit = (progress: ContainerProgress) => (progress.source === "criteria" ? "criteria" : progress.source === "file" ? "steps" : "tasks");

	function keys(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === "a" && (event.target as Element | null)?.closest?.("[data-list-table]")) {
			event.preventDefault();
			list.selection.replace(list.order);
		} else if (event.key === "Escape" && list.picked.length && !menu) list.selection.clear();
	}

	const FOLD = "flex min-h-9 min-w-0 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover) max-sm:min-h-11";
	const SHOW: { id: ProjectsShow; label: string }[] = [
		{ id: "open", label: "Open" },
		{ id: "mine", label: "Mine" },
		{ id: "closed", label: "Closed" },
	];
	/** "5 open, 2 need you. …", or what a project is while there are none. */
	const lead = $derived.by(() => {
		const open = list.containers.length;
		// As many as the "Needs you" group lists.
		const needsYou = list.containers.filter((container) => pageState(container).group === "needs_you").length;
		if (open === 0) return "Each piece of work is a project: an agent in its own branch, with its spec and its chat.";
		return `${open} open${needsYou ? `, ${needsYou} ${needsYou === 1 ? "needs" : "need"} you` : ""}. Each one is an agent in its own branch, with its spec and its chat.`;
	});
	const counts = $derived<Record<ProjectsShow, number>>({ open: list.containers.length, mine: list.mine.length, closed: list.closed.length });
</script>

<svelte:window onkeydown={keys} />

{#snippet projectName(item: ListItem)}
	{@const container = byId.get(item.id)!}
	{@const said = caption(container)}
	{@const progress = container.closedAt ? null : containerProgress(container)}
	{@const place = container.closedAt ? null : rowQueue(container)}
	{@const starts = startLabel(container)}
	{#if renaming === container.id}
		<!-- svelte-ignore a11y_autofocus -->
		<input class="h-8 min-w-0 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-2 text-(length:--text-md)/(--lh) text-fg" aria-label={`New name for ${container.title}`} title={`The folder and branch keep the name ${container.slug}`} value={container.title} autofocus onkeydown={(event) => (event.stopPropagation(), event.key === "Enter" ? void rename(container, event.currentTarget.value) : event.key === "Escape" && (renaming = null))} onblur={(event) => void rename(container, event.currentTarget.value)} />
	{:else}
		{@const line = list.lineOf(container)}
		<!-- A sub-project sits indented under its parent, which folds it; one whose parent is elsewhere says the parent's title first. -->
		<!-- Indented a fold button's width per level, so a sub-project's title lines up under its parent's. -->
		<span class="flex min-w-0 items-baseline gap-2" style:padding-left={line.depth ? `${line.depth * 32}px` : undefined} data-project-depth={line.depth}>
			{#if line.fold}
				{@const what = line.count === 1 ? "1 sub-project" : `${line.count} sub-projects`}
				<button type="button" class="grid size-6 flex-none place-items-center self-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--press) hover:text-fg max-sm:size-11" aria-expanded={line.fold === "open"} aria-label={`${line.fold === "open" ? "Fold" : "Unfold"} the ${what} of ${container.title}`} data-tip={`${line.fold === "open" ? "Fold" : "Unfold"} ${what}`} data-project-fold={container.slug} data-project-children={line.count} onclick={(event) => (event.stopPropagation(), list.foldParent(container.id))}><Icon name={line.fold === "open" ? "chevron-down" : "chevron-right"} size={16} /></button>
			{/if}
			{#if line.prefix}<span class="min-w-0 max-w-[35%] flex-none shrink truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={`A sub-project of ${line.prefix}`} data-project-parent>{line.prefix} ›</span>{/if}
			<!-- The name never gives up all its room to the progress words and the quick buttons (which keep their place while hidden): those truncate first. -->
			<!-- Resting on the name shows the project's state in a card under it (as the sidebar does beside its row), so the name keeps no tooltip of its own. -->
			<button
				type="button"
				class="min-h-8 min-w-[min(100%,5rem)] flex-none shrink truncate border-none bg-transparent p-0 text-left text-(length:--text-md)/(--lh) font-medium text-fg hover:underline max-sm:whitespace-normal"
				data-project-open
				onpointerenter={(event) => showPeek(container, event.currentTarget)}
				onpointerleave={hidePeek}
				onpointerdown={hidePeek}
				onfocus={(event) => event.currentTarget.matches(":focus-visible") && showPeek(container, event.currentTarget, true)}
				onblur={hidePeek}>{container.title || container.slug}</button
			>
			{#if progress}<span class={["min-w-0 shrink truncate text-(length:--text-sm)/(--lh) max-sm:hidden", progress.blocked ? "text-warn-text" : "text-(--text-2)"]} title={progress.source === "criteria" ? `${progress.done} of ${progress.total} acceptance criteria ticked` : progressText(progress, progressUnit(progress))} data-progress-text data-blocked={progress.blocked || undefined}>{progressText(progress, progressUnit(progress), true)}</span>{/if}
			{#if said}
				<!-- A test of a run still going failed: the caption, which says how many, turns red. -->
				{@const failing = agentAtWork(container) && testsFailing(container)}
				<span class={["flex min-w-0 flex-1 items-center gap-1 text-(length:--text-sm)/(--lh) max-sm:hidden", failing ? "text-danger-text" : "text-(--text-2)"]} data-progress-caption data-failing={failing || undefined}>{#if failing}<Icon name="circle-x" size={14} class="flex-none" />{/if}<span class="min-w-0 truncate" title={said}>{said}</span></span>
			{:else}<span class="flex-1"></span>{/if}
			{#if place}
				<!-- Its place in the merge queue ("Queued 2nd", "Merge failed"), as the queue strip says it. -->
				<span class="flex-none text-(length:--text-sm)/(--lh) max-sm:hidden" title="Merge queue" data-merge-queue={place.label}><Status variant="plain" tone={QUEUE_TONE[place.tone]} label={place.label} /></span>
			{/if}
			{#if canEdit && !container.closedAt && !container.deletingAt}
				<!-- Quick buttons while the pointer is on the row (Stop, Start work or Resume, Close); the ⋯ menu has them too, and a phone uses that. -->
				<span class="flex flex-none items-center gap-0.5 self-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 max-sm:hidden" data-row-actions>
					{#if stoppable(container)}<IconButton label="Stop the agent" size={24} disabled={!!store?.isBusy(container.id)} onclick={(event) => (event.stopPropagation(), void stop(container))} data-row-action="stop"><Icon name="square" size={14} /></IconButton>{/if}
					{#if starts}<IconButton label={starts} size={24} disabled={!!store?.isBusy(container.id)} onclick={(event) => (event.stopPropagation(), void start(container))} data-row-action="start"><Icon name="play" size={14} /></IconButton>{/if}
					<IconButton label="Close project" size={24} onclick={(event) => (event.stopPropagation(), session.closeContainer(container.id, container.slug))} data-row-action="close"><Icon name="archive" size={14} /></IconButton>
				</span>
			{/if}
		</span>
	{/if}
{/snippet}

<!--
	Where the work is, in muted words ("Asks a question", "Step 3 of 5", "Tests pass"): the group's heading already says
	what it needs. The group's own word stays for a screen reader (and the tests), from the same mapping as the group.
-->
{#snippet stateWord(container: ContainerDto)}
	{@const where = pageWhere(container)}
	<span class={["min-w-0 truncate", WHERE_TONE[where.tone]]} title={container.agentState === "error" ? (container.error ?? where.label) : where.label} data-project-where={where.tone}>{where.label}</span>
{/snippet}

{#snippet projectState(item: ListItem)}
	{@const container = byId.get(item.id)!}
	<span class="inline-flex min-w-0 max-w-full"><span class="sr-only" data-status-label>{pageState(container).label}</span>{@render stateWord(container)}</span>
{/snippet}

<!-- A phone's line under the name: the same words, without the hook tests read the row's state by. -->
{#snippet projectSub(item: ListItem)}
	{@render stateWord(byId.get(item.id)!)}
{/snippet}

{#snippet projectCells(item: ListItem)}
	{@const container = byId.get(item.id)!}
	{@render projectState(item)}
	<span class="truncate text-(--text-2)">{agentOf(container)}</span>
	{#if withRepo}<span class="truncate text-(--text-2)" data-project-repo>{repoOf(container) ?? "None"}</span>{/if}
	{#if container.additions || container.deletions}
		<span class="truncate font-mono text-(length:--text-sm)/(--lh)"><span class="text-ok-text">+{container.additions ?? 0}</span> <span class="text-danger-text">−{container.deletions ?? 0}</span></span>
	{:else}
		<span class="truncate text-(--text-2)">No changes</span>
	{/if}
{/snippet}

{#snippet closedCells(item: ListItem)}
	{@const container = byId.get(item.id)!}
	{#if withRepo}<span class="truncate text-(--text-2)">{repoOf(container) ?? "None"}</span>{/if}
	<span class="flex min-w-0 items-center gap-1">
		{#if allPrsMerged(worktreePrs(container.repos))}<span class="text-(length:--text-sm)/(--lh) text-ok-text" data-closed-merged>Merged</span>{:else}<span class="text-(--text-2)">Closed</span>{/if}
	</span>
{/snippet}

{#snippet row(container: ContainerDto, at: number)}
	{@const progress = containerProgress(container)}
	{@const drag = resourceDrag({ kind: "project", id: container.id, label: container.title || container.slug })}
	<ListRow
		item={{ id: container.id, title: container.title || container.slug }}
		columns={COLUMNS}
		tabbable={at === 0}
		selected={selected.has(container.id)}
		oncheck={(event) => list.pick(container, event.shiftKey)}
		onselect={(event) => rowClick(container, event)}
		onopen={() => session.openContainer(container.id, container.slug)}
		ondragstart={drag.ondragstart}
		name={projectName}
		cells={projectCells}
		sub={projectSub}
		end={shortWhen(container.updatedAt) || "now"}
		onmenu={canEdit ? (anchor, point) => (menu = menu?.container.id === container.id && !point ? null : { container, anchor, point }) : undefined}
		menuOpen={menu?.container.id === container.id}
		data={{
			"data-container-row": container.slug,
			"data-resource": drag["data-resource"],
			"data-resource-item": drag["data-resource-item"],
			"data-project-drop": container.id,
			"data-merge-queue-state": container.mergeQueue?.state,
			"data-status": container.status,
			"data-agent": container.agentState,
			"data-progress": progress?.percent === undefined ? undefined : String(progress.percent),
			"data-progress-source": progress?.source,
			"data-progress-steps": progress ? `${progress.done}/${progress.total}, ${progress.active} active` : undefined,
			"data-progress-blocked": progress?.blocked ? "true" : undefined,
		}}
	/>
{/snippet}

{#snippet groupRows(group: ProjectRowGroup)}
	{@const open = list.unfolded.includes(group.id) || group.items.length <= GROUP_ROWS + 1}
	{#each open ? group.items : group.items.slice(0, GROUP_ROWS) as container, at (container.id)}{@render row(container, at)}{/each}
	{#if !open}
		<div class="flex min-h-10 items-center border-t border-line pl-5">
			<Button variant="ghost" size="sm" onclick={() => (list.unfolded = [...list.unfolded, group.id])}>Show {group.items.length - GROUP_ROWS} more {group.id === "drafts" ? "drafts" : "projects"}</Button>
		</div>
	{/if}
{/snippet}

<div class="flex min-w-0 flex-col gap-4" data-projects-list>
	<div class="flex flex-wrap items-center gap-2">
		<h1 class="m-0 min-w-0 flex-1 text-h1 font-bold max-sm:text-h2">Projects</h1>
		{#if onnew}<span class="flex flex-none" data-new-project><Button variant="primary" class="max-sm:h-11" onclick={onnew}><Icon name="plus" size={16} class="flex-none" />New project</Button></span>{/if}
		<p class="m-0 basis-full text-(length:--text-md)/(--lh) text-(--text-2)" data-projects-lead>{lead}</p>
	</div>

	<div class="flex flex-wrap items-center gap-2">
		<label data-field="box" class="flex h-8 w-[240px] flex-none items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3 max-sm:h-11 max-sm:w-full">
			<Icon name="search" size={16} class="flex-none text-(--text-2)" />
			<span class="sr-only">Find a project</span>
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-sm)/(--lh) text-fg outline-none! placeholder:text-(--text-2)" placeholder="Find a project" bind:value={list.query} data-projects-find />
		</label>
		<!-- On a phone the chips scroll in their own row, cut hard at its edge, as the Files page's do. -->
		<div class="flex flex-wrap items-center gap-2 max-sm:basis-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:thin]" role="group" aria-label="Show">
			{#each SHOW as chip (chip.id)}
				<Button variant="secondary" size="sm" class={cx("flex-none", list.show !== chip.id && "border-(--text-3) text-(--text-2)")} pressed={list.show === chip.id} onclick={() => list.setShow(list.show === chip.id && chip.id !== "open" ? "open" : chip.id)} data-projects-filter={chip.id} {...chip.id === "closed" ? { "data-closed-section": list.show === "closed" ? "open" : "folded", "data-closed-count": String(counts.closed) } : {}}>{chip.label} <span class="font-normal">{counts[chip.id]}</span></Button>
			{/each}
		</div>
		<span class="flex flex-1 justify-end gap-1 max-sm:basis-full">
			<Button variant="ghost" size="sm" haspopup="menu" expanded={!!filterAt} class={list.agent || list.repo ? "font-semibold" : ""} onclick={(event) => (filterAt = filterAt ? null : (event.currentTarget as HTMLElement))} data-projects-filter-menu>{list.agent ?? list.repo ?? "Filter"}<Icon name="chevron-down" size={16} class="flex-none" /></Button>
			<Button variant="ghost" size="sm" haspopup="menu" expanded={!!groupAt} onclick={(event) => (groupAt = groupAt ? null : (event.currentTarget as HTMLElement))} data-projects-group-menu>{GROUP_BY_LABEL[list.groupBy]}<Icon name="chevron-down" size={16} class="flex-none" /></Button>
		</span>
	</div>

	{#if queue.length > 0 && list.show !== "closed"}
		<!-- The workspace's merge queue first, unfolded unless folded: the projects it holds in the order it merges them, then the failed ones, and the switch that stops it. -->
		<div bind:this={queueStrip} class="flex flex-none scroll-mt-4 flex-col rounded-(--r-3) border border-line bg-(--panel) p-1" data-merge-queue-strip={queuePaused ? "paused" : "running"} data-merge-queue-count={inQueue.length}>
			<div class="flex items-center gap-1">
				<button type="button" class={[FOLD, "flex-1"]} aria-expanded={queueOpen} aria-controls="merge-queue-list" data-merge-queue-fold onclick={foldQueue}>
					<Icon name={queueOpen ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-(--text-2)" />
					<span class="flex min-w-0 flex-1">{#if queuePaused}<Status variant="plain" label="Merge queue paused" tone="warn" class="min-w-0 shrink" />{:else}<span class="truncate font-medium">Merge queue</span>{/if}</span>
					<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{inQueue.length}</span>
				</button>
				{#if canEdit && inQueue.length > 0}
					<button type="button" class="min-h-8 flex-none rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover) disabled:opacity-50 max-sm:min-h-11" disabled={!!store?.busy?.startsWith("queue-")} data-merge-queue-toggle onclick={() => void pauseQueue(!queuePaused)}>{queuePaused ? "Resume" : "Pause"}</button>
				{/if}
			</div>
			{#if queueOpen}
				<ol id="merge-queue-list" class="m-0 flex list-none flex-col p-0 pl-6" aria-label={`Merge queue, ${inQueue.length} ${inQueue.length === 1 ? "project" : "projects"}${queue.length > inQueue.length ? `, ${queue.length - inQueue.length} failed` : ""}`} data-merge-queue-list>
					{#each queue as entry (entry.container.id)}
						{@const container = entry.container}
						<li class="flex min-h-9 min-w-0 items-center gap-2 px-2 text-(length:--text-sm)/(--lh) max-sm:min-h-11" data-merge-queue-item={container.slug} data-merge-queue-position={entry.position ?? undefined} data-merge-queue-failed={entry.failed || undefined}>
							<span class="w-5 flex-none text-right tabular-nums text-(--text-2)" aria-hidden={entry.failed || undefined}>{entry.position ?? "–"}</span>
							<button type="button" class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-fg hover:underline" title={container.title} onclick={() => session.openContainer(container.id, container.slug)}>{container.title}</button>
							{#if container.mergeQueue?.into}<span class="min-w-0 max-w-40 flex-none truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" title={`Merges into ${container.mergeQueue.into}`} data-merge-queue-into={container.mergeQueue.into}>→ {container.mergeQueue.into}</span>{/if}
							{#if entry.caption}<Status variant="plain" tone={QUEUE_TONE[entry.caption.tone]} label={entry.caption.label} class="min-w-0 flex-none" />{/if}
							{#if entry.failed && canEdit}
								<button type="button" class="min-h-8 flex-none rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover) disabled:opacity-50 max-sm:min-h-11" disabled={!!store?.isBusy(container.id)} data-merge-queue-retry onclick={() => void retryMerge(container)}>Retry</button>
								<button type="button" class="min-h-8 flex-none rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg disabled:opacity-50 max-sm:min-h-11" disabled={!!store?.isBusy(container.id)} data-merge-queue-remove onclick={() => void dequeue(container)}>Remove</button>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</div>
	{/if}

	{#if list.show === "closed"}
		{#if list.found.length}
			<ListTable label="Closed projects" columns={CLOSED_COLUMNS} heads={[{ label: "Name" }, ...(withRepo ? [{ label: "Repository" }] : []), { label: "State" }, { label: "Closed", end: true, sort: list.sort }]} onsort={() => (list.sort = list.sort === "desc" ? "asc" : "desc")} data={{ "data-closed-list": "" }}>
				{#each list.found as container, at (container.id)}
					<ListRow
						item={{ id: container.id, title: container.title || container.slug }}
						columns={CLOSED_COLUMNS}
						tabbable={at === 0}
						onselect={(event) => (event.target as Element).closest("[data-project-open]") && session.openContainer(container.id, container.slug)}
						onopen={() => session.openContainer(container.id, container.slug)}
						name={projectName}
						cells={closedCells}
						end={store?.isBusy(container.id) ? "Working on it" : shortWhen(container.closedAt) || "None"}
						onmenu={canEdit ? (anchor, point) => (menu = { container, anchor, point }) : undefined}
						menuOpen={menu?.container.id === container.id}
						data={{ "data-closed-row": container.slug }}
					/>
				{/each}
				{#snippet foot()}
					<span>{list.found.length} closed</span>
					<!-- Sizes, "Delete all" and the rest live in the workspace settings. -->
					<Button variant="ghost" size="xs" onclick={() => openSettings("projects")} data-closed-manage>Manage closed projects</Button>
				{/snippet}
			</ListTable>
		{:else}
			<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-6 py-8 text-(length:--text-md)/(--lh) text-(--text-2)" data-projects-empty>{list.closed.length ? "No closed project matches." : "No closed projects."}</p>
		{/if}
	{:else if list.found.length}
		<ListTable label="Projects" columns={COLUMNS} heads={[{ label: "Name" }, { label: "State" }, { label: "Agents" }, ...(withRepo ? [{ label: "Repository" }] : []), { label: "Changes" }, { label: "Updated", end: true, sort: list.sort }]} grouped checkable onsort={() => (list.sort = list.sort === "desc" ? "asc" : "desc")}>
			{#each list.groups as group (group.id)}
				{#if list.groupBy === "none"}
					<div role="listbox" aria-multiselectable="true" aria-label="Projects" data-project-group="all">{@render groupRows(group)}</div>
				{:else}
					{@const toQueue = group.id === "merge" && canEdit ? readyItems(group) : []}

					<ListTableGroup label={group.label} tone={group.tone} icon={group.icon} count={group.items.length} checked={list.groupState(group)} oncheck={canEdit ? () => list.toggleGroup(group) : undefined} data={{ "data-project-group": group.id }} action={toQueue.length ? queueAll : undefined}>
						{@render groupRows(group)}
					</ListTableGroup>
					{#snippet queueAll()}
						<Button variant="secondary" size="xs" onclick={() => list.bulk.ask("queue", toQueue)} data-queue-ready>{toQueue.length === 1 ? "Queue for merge" : `Queue all ${toQueue.length} for merge`}</Button>
					{/snippet}
				{/if}
			{/each}
		</ListTable>
	{:else}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-6 py-8 text-(length:--text-md)/(--lh) text-(--text-2)" data-projects-empty>{list.containers.length ? "No project matches." : "No open project. Say what you want on Home, or select blocks on a canvas, and a project starts from it."}</p>
	{/if}
</div>

{#if list.picked.length > 0}
	<SelectionBar variant="dock" label={`${list.picked.length} projects selected`} count={list.picked.length} actions={list.actions} running={list.running} shortcuts={SHORTCUTS} onaction={(id) => list.act(id)} onclear={() => list.selection.clear()} />
{/if}

{#if filterAt}
	<Menu anchor={filterAt} placement="bottom-end" width={240} label="Filter projects" onclose={() => (filterAt = null)}>
		<MenuItem checked={!list.agent && !list.repo} onselect={() => ((filterAt = null), (list.agent = null), (list.repo = null))}>All projects</MenuItem>
		{#if list.agents.length}
			<MenuDivider />
			{#each list.agents as agent (agent)}<MenuItem checked={list.agent === agent} onselect={() => ((filterAt = null), (list.agent = list.agent === agent ? null : agent), (list.repo = null))}><span data-projects-filter-agent={agent}>{agent}</span></MenuItem>{/each}
		{/if}
		{#if list.repos.length}
			<MenuDivider />
			{#each list.repos as repo (repo)}<MenuItem checked={list.repo === repo} onselect={() => ((filterAt = null), (list.repo = list.repo === repo ? null : repo), (list.agent = null))}><span data-projects-filter-repo={repo}>{repo}</span></MenuItem>{/each}
		{/if}
	</Menu>
{/if}

{#if groupAt}
	<Menu anchor={groupAt} placement="bottom-end" width={220} label="Group projects" onclose={() => (groupAt = null)}>
		{#each Object.keys(GROUP_BY_LABEL) as id (id)}
			<MenuItem checked={list.groupBy === id} onselect={() => ((groupAt = null), (list.groupBy = id as ProjectsGroupBy))}>{GROUP_BY_LABEL[id as ProjectsGroupBy].replace("Group: ", "By ")}</MenuItem>
		{/each}
	</Menu>
{/if}

{#if menu && canEdit && list.show !== "closed" && actsOnSelection(menu.container.id, { ids: list.picked.map((container) => container.id), actionable: list.actions.length > 0 })}
	<!-- A row of a selection of several: what the selection bar does, where the pointer is. -->
	<BulkMenu anchor={menu.anchor} point={menu.point} count={list.picked.length} text={`${list.picked.length} projects selected`} label={`Actions for ${list.picked.length} selected projects`} actions={list.actions} running={list.running} onaction={(id) => list.act(id)} ondeselect={() => menu && list.selection.toggle(menu.container.id)} onclear={() => list.selection.clear()} onclose={() => (menu = null)} />
{:else if menu && list.show === "closed"}
	{@const target = menu.container}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem disabled={store?.isBusy(target.id)} onselect={() => void reopen(target)}>Reopen</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" disabled={store?.isBusy(target.id)} onselect={() => session.deleteContainer(target.id, target.slug)}>Delete forever</MenuItem>
	</Menu>
{:else if menu}
	{@const target = menu.container}
	{@const starts = startLabel(target)}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem onselect={() => void copyText(new URL(session.containerHref(target.slug), window.location.origin).href).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error"))}>Copy link</MenuItem>
		<MenuItem onselect={() => (renaming = target.id)}>Rename</MenuItem>
		<MenuItem onselect={() => list.pick(target, false)}>{selected.has(target.id) ? "Deselect" : "Select"}</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</MenuItem>
		{#if starts}<MenuItem onselect={() => void start(target)}>{starts}</MenuItem>{/if}
		{#if stoppable(target)}<MenuItem onselect={() => void stop(target)}>Stop the agent</MenuItem>{/if}
		{#if target.readyToMergeAt && !target.mergeQueue}
			<MenuItem onselect={() => void markReady(target, false)}>Back to review</MenuItem>
		{:else if pageState(target).group === "review" || pageState(target).group === "ship"}
			<MenuItem onselect={() => void markReady(target, true)}>Mark ready to merge</MenuItem>
		{/if}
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

<!-- Only while its name is still on the page: a row that moves to another group draws a new one. -->
{#if peek && byId.get(peek.id) && peek.anchor.isConnected}
	<ProjectHoverCard container={byId.get(peek.id)!} anchor={peek.anchor} />
{/if}

<ProjectBulkDialogs bulk={list.bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => void openSettings("general")} />
