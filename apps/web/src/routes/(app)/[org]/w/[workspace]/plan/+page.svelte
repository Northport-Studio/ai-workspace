<script lang="ts">
	/*
	 * Plan: one cycle at a time. Its bar (phases, dates, today, progress), its goals as cards that filter the tasks,
	 * and its tasks: in Cycles, the cycle before (folded), this one and the two after, with the backlog as a rail to
	 * drag from; in Board, this cycle by status. Cycles come from the workspace's schedule (Cycle settings); with
	 * none, the page asks how often the team plans. Events and imported sheets are made from the cycle's menu.
	 * "Start a project" from a task makes a project with the task as its context.
	 */
	import { untrack } from "svelte";
	import { goto, replaceState } from "$app/navigation";
	import { page } from "$app/state";
	import type { LinkedRow } from "@yard/shared/ui";
	import type { CycleDto, Phase, TaskDto, TaskStatus } from "@yard/shared/contract";
	import { Banner, Button, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, PageHeader, SidePanel, TextArea, TextField } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { kindItems, titleIn } from "#lib/links/attach-items.ts";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";
	import { resultHref } from "#lib/search/search.svelte.ts";
	import { NO_FILTER, PlanState, addDays, dayOf, draftOf, filterTasks, neighbours, ruleOf, statsOf, today, type ScheduleDraft, type TaskFilter } from "#lib/plan/plan.svelte.ts";
	import BacklogRail from "#lib/plan/BacklogRail.svelte";
	import CycleBar from "#lib/plan/CycleBar.svelte";
	import CycleHeader from "#lib/plan/CycleHeader.svelte";
	import CyclesView from "#lib/plan/CyclesView.svelte";
	import GoalCards, { type GoalDraft } from "#lib/plan/GoalCards.svelte";
	import PhasesPanel from "#lib/plan/PhasesPanel.svelte";
	import PlanToolbar, { type PlanView } from "#lib/plan/PlanToolbar.svelte";
	import ScheduleForm from "#lib/plan/ScheduleForm.svelte";
	import StatusBoard from "#lib/plan/StatusBoard.svelte";
	import TaskPanel, { type TaskChange } from "#lib/plan/TaskPanel.svelte";

	const session = useSession();
	$effect(() => untrack(() => session.setView("plan")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const plan = $derived(workspaceId ? new PlanState(workspaceId) : null);
	$effect(() => plan?.start());
	const now = today();
	const canEdit = $derived(session.canEdit);

	let people = $state<{ userId: string; name: string }[]>([]);
	$effect(() => {
		const org = session.workspace?.orgId;
		if (org) untrack(async () => (people = (await unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org } } }))).members));
	});

	// ── What the address keeps: ?cycle= ?view= ?goal= ?task= ?backlog=1 ──
	const params = page.url.searchParams;
	const refParam = params.get("ref");
	let view = $state<PlanView>(params.get("view") === "board" ? "board" : "cycles");
	let filter = $state<TaskFilter>({ ...NO_FILTER, goalId: params.get("goal") });
	let opened = $state<string | null>(params.get("task") ?? (refParam?.startsWith("task:") ? refParam.slice("task:".length) : null));
	let backlogOpen = $state(params.get("backlog") === "1");
	const asked = params.get("cycle") ?? (refParam?.startsWith("cycle:") ? refParam.slice("cycle:".length) : null);
	let pickedAsked = false;
	$effect(() => {
		if (!plan?.loaded || pickedAsked) return;
		pickedAsked = true;
		if (asked && asked !== plan.cycleId) untrack(() => void plan.select(asked));
	});
	$effect(() => {
		if (!plan?.loaded) return;
		const next = new URLSearchParams();
		const current = plan.cycles.find((c) => c.startsOn <= now && now <= c.endsOn && c.kind === "cycle");
		if (plan.cycleId && plan.cycleId !== current?.id) next.set("cycle", plan.cycleId);
		if (view === "board") next.set("view", "board");
		if (filter.goalId) next.set("goal", filter.goalId);
		if (opened) next.set("task", opened);
		if (backlogOpen) next.set("backlog", "1");
		const url = `${base}/plan${next.size ? `?${next}` : ""}`;
		untrack(() => {
			if (`${page.url.pathname}${page.url.search}` !== url) replaceState(url, page.state);
		});
	});

	// ── The shown cycle ──
	const cycle = $derived(plan?.cycle ?? null);
	const all = $derived([...(plan?.cycles ?? []), ...(plan?.archived ?? [])]);
	const around = $derived(neighbours(all, plan?.cycleId ?? null));
	const isEvent = $derived(cycle?.kind === "event");
	const shownView = $derived<PlanView>(isEvent ? "board" : view);
	const schedule = $derived(plan?.schedule?.schedule ?? null);
	const me = $derived(session.user.id);
	const shown = (list: TaskDto[]) => filterTasks(list, filter, me).filter((t) => t.status !== "dropped");
	const byCycle = $derived(Object.fromEntries(Object.entries(plan?.byCycle ?? {}).map(([id, list]) => [id, shown(list)])));
	const stats = $derived(statsOf(plan?.tasks ?? []));
	const goals = $derived(cycle?.goals ?? []);
	$effect(() => {
		// A goal of another cycle filters nothing: drop it.
		if (filter.goalId && cycle && !goals.some((g) => g.id === filter.goalId)) untrack(() => (filter = { ...filter, goalId: null }));
	});
	const allTasks = $derived([...Object.values(plan?.byCycle ?? {}).flat(), ...(plan?.backlog ?? [])]);
	const findTask = (id: string) => allTasks.find((t) => t.id === id);

	// ── Tasks ──
	const done = (task: TaskDto, isDone: boolean) => plan?.updateTask(task, { status: isDone ? "done" : task.status === "done" ? "todo" : task.status });
	function moveTo(ids: string[], cycleId: string | null) {
		for (const id of ids) {
			const task = findTask(id);
			if (task && task.cycleId !== cycleId) void plan?.moveTask(task, { cycleId });
		}
	}
	function setStatus(ids: string[], status: TaskStatus) {
		for (const id of ids) {
			const task = findTask(id);
			if (task && task.status !== status) void plan?.moveTask(task, { status, ...(task.cycleId !== cycle?.id && cycle ? { cycleId: cycle.id } : {}) });
		}
	}
	const add = async (where: { cycleId: string | null; status?: TaskStatus }, title: string) => !!(await plan?.createTask({ title, ...where, cycleGoalId: where.cycleId && where.cycleId === cycle?.id ? filter.goalId : null }));
	const openTask = (task: TaskDto) => (opened = opened === task.id ? null : task.id);
	const openedTask = $derived(opened ? (findTask(opened) ?? null) : null);
	let starting = $state<string | null>(null);
	async function startProject(task: TaskDto) {
		if (!plan) return;
		starting = task.id;
		const text = [`Work on [[task:${task.id}]](${task.ref} ${task.title})`, task.body ?? ""].filter(Boolean).join("\n\n");
		const made = await session.askNewProject(text, { title: task.title, open: false });
		if (made) await plan.updateTask(task, { containerId: made.id, status: task.status === "todo" ? "doing" : task.status });
		starting = null;
	}
	function change(task: TaskDto, next: TaskChange) {
		void plan?.updateTask(task, next);
	}
	async function removeTask(task: TaskDto) {
		opened = null;
		await plan?.removeTask(task);
	}

	// ── Goals ──
	const addGoal = async (goal: GoalDraft) => !!(cycle && (await plan?.addGoal(cycle.id, goal)));

	// ── Phases ──
	let phasesOpen = $state(false);
	const savePhases = async (phases: Phase[], saveAsTemplate: boolean) => !!(cycle && (await plan?.updateCycle(cycle.id, { phases, ...(saveAsTemplate ? { saveAsTemplate } : {}) })));

	// ── Making an event, or a cycle from a sheet ──
	let making = $state<null | "event" | "import">(null);
	let draft = $state({ name: "", startsOn: now, endsOn: addDays(now, 13), text: "" });
	async function make() {
		if (!plan || !draft.name.trim()) return;
		const body = { name: draft.name.trim(), startsOn: draft.startsOn, endsOn: draft.endsOn };
		const made = making === "import" ? await plan.importCycle({ ...body, text: draft.text }) : await plan.createCycle({ ...body, kind: "event" });
		if (made) {
			making = null;
			draft = { name: "", startsOn: now, endsOn: addDays(now, 13), text: "" };
		}
	}
	let menu = $state<HTMLElement | null>(null);

	// ── No schedule yet ──
	let first = $state<ScheduleDraft>(draftOf(null, now));
	let startingCycles = $state(false);
	async function startCycles() {
		startingCycles = true;
		await plan?.saveSchedule({ rule: ruleOf(first), nameStyle: "number", unfinished: "roll", phaseTemplate: [] });
		startingCycles = false;
	}
	const empty = $derived(!!plan?.loaded && !plan.cycles.length && !plan.archived.length);

	// ── Linked: the open task's and the cycle's links, attachments and comments ──
	const taskItems = $derived(kindItems("task", "Tasks", allTasks.map((t) => ({ id: t.id, title: `${t.ref} ${t.title}` }))));
	const cycleItems = $derived(kindItems("cycle", "Cycles", all.map((c) => ({ id: c.id, title: c.name }))));
	const ownItems = $derived([...taskItems, ...cycleItems]);
	const titles = (key: string) => titleIn(ownItems)(key);
	const openedTaskId = $derived(openedTask?.id ?? null);
	let taskLinked = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = openedTaskId;
		if (!id || !workspaceId) return;
		const state = new EntityLinked(workspaceId, `task:${id}`, { label: () => openedTask?.title ?? "", titles, toast: (text) => session.toast(text, "error") });
		taskLinked = state;
		const stop = untrack(() => state.start());
		return () => {
			stop();
			if (taskLinked === state) taskLinked = null;
		};
	});
	const cycleId = $derived(cycle?.id ?? null);
	let cycleLinked = $state<EntityLinked | null>(null);
	let linkedOpen = $state(false);
	$effect(() => {
		const id = cycleId;
		if (!id || !workspaceId) return;
		const state = new EntityLinked(workspaceId, `cycle:${id}`, { label: () => cycle?.name ?? "", titles, toast: (text) => session.toast(text, "error") });
		cycleLinked = state;
		const stop = untrack(() => state.start());
		return () => {
			stop();
			if (cycleLinked === state) cycleLinked = null;
		};
	});
	const linkedCount = $derived(cycleLinked ? cycleLinked.linked.outgoing.length + cycleLinked.linked.incoming.length + cycleLinked.linked.attached.length : 0);
	/** A task or cycle opens here; anything else on its own page. */
	function openLinked(row: LinkedRow) {
		const at = row.key.indexOf(":");
		const kind = row.key.slice(0, at);
		const id = row.key.slice(at + 1);
		if (kind === "task" && findTask(id)) return void (opened = id);
		if (kind === "cycle" && all.some((c) => c.id === id)) return void ((linkedOpen = false), plan?.select(id));
		void goto(resultHref({ ref: row.key }, base));
	}
	const settingsHref = $derived(`${base}/plan/settings`);
	const pick = (c: CycleDto | null) => c && plan?.select(c.id);
</script>

<div class="flex h-full min-h-0 bg-bg" data-plan-page>
	<div class="flex min-w-0 flex-1 flex-col overflow-auto">
		{#if cycle && plan}
			<CycleHeader {cycle} day={dayOf(cycle, now)} repeats={schedule?.summary ?? null} linked={linkedCount} hasPrev={!!around.prev} hasNext={!!around.next} onprev={() => pick(around.prev)} onnext={() => pick(around.next)} onlinked={() => (linkedOpen = true)} {settingsHref}>
				{#snippet action()}
					{#if canEdit}<IconButton label="More for this cycle" size={28} onclick={(event: MouseEvent) => (menu = event.currentTarget as HTMLElement)} data-plan-cycle-menu><Icon name="dots" size={16} /></IconButton>{/if}
				{/snippet}
			</CycleHeader>
		{:else}
			<PageHeader variant="bar" bold title="Plan" description="Cycles, goals and tasks">
				{#snippet action()}
					<Button size="sm" variant="secondary" pressed={backlogOpen} onclick={() => (backlogOpen = !backlogOpen)} data-plan-backlog-toggle><Icon name="archive" size={14} />Backlog · {plan?.backlog.length ?? 0}</Button>
				{/snippet}
			</PageHeader>
		{/if}

		{#if plan?.error}<p class="mx-6 mt-3 text-small text-danger-text max-sm:mx-4" role="alert">{plan.error}</p>{/if}
		{#if plan?.loaded && !schedule && !empty && canEdit}
			<div class="mx-6 mt-4 max-sm:mx-4">
				<Banner tone="info" data-plan-no-schedule="">
					Cycles here are made by hand. Set a schedule and new cycles start on their own, with unfinished tasks rolling over.
					{#snippet action()}<Button size="sm" variant="secondary" href={settingsHref}>Set a schedule</Button>{/snippet}
				</Banner>
			</div>
		{/if}

		{#if making}
			<form class="mx-6 mt-4 flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 max-sm:mx-4" onsubmit={(event) => (event.preventDefault(), make())} data-plan-make={making}>
				<div class="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
					<TextField size="sm" label="Name" placeholder={making === "event" ? "Offsite" : "Cycle 12"} value={draft.name} oninput={(value) => (draft.name = value)} />
					<label class="flex flex-col gap-1 text-small text-fg-muted">Starts<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.startsOn} /></label>
					<label class="flex flex-col gap-1 text-small text-fg-muted">Ends<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.endsOn} /></label>
				</div>
				{#if making === "import"}
					<TextArea rows={6} ariaLabel="Sprint sheet" placeholder={"Paste the sheet with its header row: Area, Goal, Driver, Contributors, Informed, Effort, Impact, and any date columns (they become dates on the cycle)"} value={draft.text} oninput={(value) => (draft.text = value)} />
				{/if}
				<div class="flex gap-2">
					<Button size="sm" variant="primary" type="submit" disabled={!draft.name.trim() || draft.endsOn < draft.startsOn || (making === "import" && !draft.text.trim())}>{making === "import" ? "Import" : "Create"}</Button>
					<Button size="sm" variant="ghost" onclick={() => (making = null)}>Cancel</Button>
				</div>
			</form>
		{/if}

		{#if empty && plan}
			<section class="mx-auto flex w-full max-w-2xl flex-col gap-5 px-6 py-12 max-sm:px-4" data-plan-empty>
				<div class="flex flex-col gap-2">
					<h2 class="m-0 text-h2 font-semibold">How often does your team plan?</h2>
					<p class="m-0 text-body text-fg-muted">Pick a schedule and cycles start on their own. Unfinished tasks roll over to the next one. Add phases and dates to a cycle when you need them.</p>
				</div>
				<ScheduleForm draft={first} nameStyle="number" firstNumber={1} {now} custom={false} title="Your first cycles" disabled={!canEdit} onchange={(next) => (first = next)} />
				{#if canEdit}
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="primary" loading={startingCycles} onclick={startCycles} data-plan-start-cycles>Start cycles</Button>
						<Button variant="ghost" onclick={() => (making = "import")} data-plan-import>Import a sheet</Button>
						<span class="flex-1"></span>
						{#if plan.backlog.length}<span class="text-small text-fg-muted">{plan.backlog.length} {plan.backlog.length === 1 ? "task" : "tasks"} in the backlog can go into the first cycle</span>{/if}
					</div>
				{/if}
			</section>
		{:else if cycle && plan}
			<div class="flex flex-col gap-6 px-6 py-4 max-sm:px-4">
				<CycleBar {cycle} {stats} {now} {canEdit} onphases={() => (phasesOpen = true)} />
				<GoalCards {goals} selectedId={filter.goalId} {people} {canEdit} onselect={(goalId) => (filter = { ...filter, goalId })} onadd={addGoal} onsave={(id, goal) => plan.updateGoal(id, goal)} onremove={(id) => plan.removeGoal(id)} />
				<section class="flex flex-col gap-3">
					<PlanToolbar view={shownView} views={isEvent ? ["board"] : ["cycles", "board"]} {filter} {goals} {people} backlog={plan.backlog.length} {backlogOpen} onview={(next) => (view = next)} onfilter={(next) => (filter = next)} onbacklog={() => (backlogOpen = !backlogOpen)} />
					{#if shownView === "cycles" && plan.window.current}
						<CyclesView past={plan.window.past} current={plan.window.current} next={plan.window.next} tasks={byCycle} {now} {canEdit} selectedId={opened} onopen={openTask} ondone={done} onmove={moveTo} onadd={(id, title) => add({ cycleId: id }, title)} onundo={(fromId) => plan.undoRollover(fromId)} onpick={(id) => plan.select(id)} />
					{:else}
						<StatusBoard tasks={byCycle[cycle.id] ?? []} {now} {canEdit} selectedId={opened} onopen={openTask} ondone={done} onstatus={setStatus} onadd={(title) => add({ cycleId: cycle.id, status: "todo" }, title)} />
					{/if}
				</section>
			</div>
		{:else if plan?.loaded}
			<EmptyState size="page" title="No cycle to show">Set a schedule in Cycle settings, or make an event. Tasks without a cycle wait in the Backlog.</EmptyState>
		{/if}
	</div>

	{#if backlogOpen && plan}
		<BacklogRail tasks={shown(plan.backlog)} {now} {canEdit} selectedId={opened} onopen={openTask} ondone={done} onmove={(ids) => moveTo(ids, null)} onadd={(title) => add({ cycleId: null }, title)} onclose={() => (backlogOpen = false)} />
	{/if}
</div>

{#if menu && cycle && plan}
	<Menu anchor={menu} onclose={() => (menu = null)}>
		<MenuItem icon="calendar" onselect={() => (making = "event")}>New event</MenuItem>
		<MenuItem icon="inbox" onselect={() => (making = "import")}>Import a sheet</MenuItem>
		<MenuDivider />
		{#if cycle.archivedAt}
			<MenuItem icon="undo" onselect={() => plan.updateCycle(cycle.id, { archived: false })}>Restore {cycle.name}</MenuItem>
		{:else}
			<MenuItem icon="archive" onselect={() => plan.updateCycle(cycle.id, { archived: true })}>Archive {cycle.name}</MenuItem>
		{/if}
	</Menu>
{/if}

{#if phasesOpen && cycle}
	<PhasesPanel {cycle} hasSchedule={!!schedule} onsave={savePhases} onclose={() => (phasesOpen = false)} />
{/if}

{#if openedTask && plan}
	{@const task = openedTask}
	<TaskPanel
		{task}
		cycles={plan.cycles}
		goals={all.find((c) => c.id === task.cycleId)?.goals ?? []}
		{people}
		{canEdit}
		projectHref={task.project ? `${base}/c/${task.project.slug}` : null}
		starting={starting === task.id}
		onchange={(next) => change(task, next)}
		onstart={() => startProject(task)}
		onremove={() => removeTask(task)}
		onclose={() => (opened = null)}
	>
		{#snippet linked()}
			{#if taskLinked?.key === `task:${task.id}`}<EntityLinkedPanel state={taskLinked} title={task.title} {canEdit} me={session.user.id} own={ownItems} onopen={openLinked} />{/if}
		{/snippet}
	</TaskPanel>
{/if}

{#if linkedOpen && cycle}
	<SidePanel title={`Linked · ${cycle.name}`} description="Links, attachments and comments on this cycle." onclose={() => (linkedOpen = false)} data={{ "data-plan-cycle-linked": "" }}>
		{#if cycleLinked?.key === `cycle:${cycle.id}`}<EntityLinkedPanel state={cycleLinked} title={cycle.name} {canEdit} me={session.user.id} own={ownItems} onopen={openLinked} class="-mx-4" />{/if}
	</SidePanel>
{/if}
