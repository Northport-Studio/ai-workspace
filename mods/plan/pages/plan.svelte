<script lang="ts">
	/*
	 * Plan: the current cycle — key dates, goals per area with progress, and its tasks by week (Weeks) or by status
	 * (Board) — and the Backlog of tasks without a cycle. Past cycles stay readable from the cycle picker. A cycle can
	 * be made from scratch or from a pasted sprint sheet (CSV/TSV). "Start a project" from a task makes a project with
	 * the task as its context and shows the project's state and pull requests on the task.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { CycleDto, TaskDto, TaskStatus } from "@yard/shared/contract";
	import { Avatar, Button, EmptyState, Icon, IconButton, PageHeader, Segmented, Select, TextArea, TextField, cx } from "@yard/shared/ui";
	import { api, unwrap } from "@yard/web/lib/api.ts";
	import { runModWithApproval } from "@yard/web/lib/mods/run-action.ts";
	import { BOARD, PlanState, STATUS_LABEL, addDays, doneIn, today, weekIndex, weeksOf } from "@yard/web/lib/plan/plan.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import type { LinkedRow } from "@yard/shared/ui";
	import { kindItems, titleIn } from "@yard/web/lib/links/attach-items.ts";
	import { EntityLinked } from "@yard/web/lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "@yard/web/lib/links/EntityLinkedPanel.svelte";
	import { entityHref } from "@yard/shared/entity";

	const session = useSession();
	$effect(() => untrack(() => session.setView("plan")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const plan = $derived(workspaceId ? new PlanState(workspaceId) : null);
	$effect(() => plan?.start());

	let people = $state<{ userId: string; name: string }[]>([]);
	$effect(() => {
		const org = session.workspace?.orgId;
		if (org) untrack(async () => (people = (await unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org } } }))).members));
	});
	const personOptions = $derived([{ value: "", label: "No one" }, ...people.map((p) => ({ value: p.userId, label: p.name }))]);

	type View = "weeks" | "board" | "backlog";
	let view = $state<View>((page.url.searchParams.get("view") as View) ?? "weeks");
	const cycle = $derived(plan?.cycle ?? null);
	const now = today();
	const weeks = $derived(cycle ? weeksOf(cycle, now) : []);
	const cycleOptions = $derived([...(plan?.cycles ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.kind === "event" ? "Event" : `${c.startsOn} – ${c.endsOn}` })), ...(plan?.archived ?? []).map((c) => ({ value: c.id, label: c.name, hint: "Archived" }))]);

	// ── Making a cycle ──────────────────────────────────────────────────
	let making = $state<null | "cycle" | "event" | "import">(null);
	let draft = $state({ name: "", startsOn: now, endsOn: addDays(now, 27), text: "" });
	async function make() {
		if (!plan || !draft.name.trim()) return;
		const made = making === "import" ? await plan.importCycle({ ...draft, name: draft.name.trim() }) : await plan.createCycle({ name: draft.name.trim(), startsOn: draft.startsOn, endsOn: draft.endsOn, kind: making === "event" ? "event" : "cycle" });
		if (made) {
			making = null;
			draft = { name: "", startsOn: now, endsOn: addDays(now, 27), text: "" };
		}
	}

	// ── Key dates ───────────────────────────────────────────────────────
	let editingDates = $state(false);
	let dates = $state<{ label: string; on: string }[]>([]);
	const editDates = (c: CycleDto) => {
		dates = c.milestones.map((m) => ({ ...m }));
		editingDates = true;
	};
	async function saveDates(c: CycleDto) {
		await plan?.updateCycle(c.id, { milestones: dates.filter((d) => d.label.trim() && d.on) });
		editingDates = false;
	}

	// ── Goals ───────────────────────────────────────────────────────────
	let goalDraft = $state({ area: "", title: "", driverId: "" });
	async function addGoal(c: CycleDto) {
		if (!goalDraft.area.trim() || !goalDraft.title.trim()) return;
		if (await plan?.addGoal(c.id, { area: goalDraft.area.trim(), title: goalDraft.title.trim(), driverId: goalDraft.driverId || null })) goalDraft = { area: goalDraft.area, title: "", driverId: "" };
	}
	const score = (n: number | null) => (n ? `${n}/5` : "—");
	const SCORES = [{ value: "", label: "—" }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}/5` }))];

	// ── Tasks ───────────────────────────────────────────────────────────
	let newTask = $state("");
	async function addTask(where: { cycleId?: string | null; plannedOn?: string | null; status?: TaskStatus }) {
		const title = newTask.trim();
		if (!title || !plan) return;
		if (await plan.createTask({ title, ...where })) newTask = "";
	}
	const weekOptions = $derived([{ value: "", label: "No week" }, ...weeks.map((w) => ({ value: w.from, label: `${w.label} · ${w.from.slice(5)}` }))]);
	const statusOptions = (Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }));
	const goalOptions = $derived([{ value: "", label: "No goal" }, ...(cycle?.goals ?? []).map((g) => ({ value: g.id, label: `${g.area} · ${g.title}` }))]);
	const moveOptions = $derived([{ value: "", label: "Backlog" }, ...(plan?.cycles ?? []).map((c) => ({ value: c.id, label: c.name }))]);

	const refParam = page.url.searchParams.get("ref");
	let opened = $state<string | null>(page.url.searchParams.get("task") ?? (refParam?.startsWith("task:") ? refParam.slice("task:".length) : null));
	// From search or a backlink to a cycle: that cycle.
	$effect(() => {
		if (plan?.loaded && refParam?.startsWith("cycle:")) untrack(() => void plan.select(refParam.slice("cycle:".length)));
	});
	// The open task's title and notes, saved when the field is left.
	let edit = $state({ title: "", body: "" });
	function toggle(task: TaskDto) {
		opened = opened === task.id ? null : task.id;
		edit = { title: task.title, body: task.body ?? "" };
	}
	let starting = $state<string | null>(null);
	async function startProject(task: TaskDto) {
		if (!plan) return;
		starting = task.id;
		try {
			// The person pressed Start: core.task.start makes the project with the task as context and links it back.
			await runModWithApproval(workspaceId, "core.task.start", { task: task.id }, { approved: true, caller: "plan" });
			await plan.loadTasks();
		} catch (error) {
			session.toast(error instanceof Error ? error.message : "The project could not be started.", "error");
		} finally {
			starting = null;
		}
	}
	const unplanned = $derived((plan?.tasks ?? []).filter((t) => weekIndex(weeks, t.plannedOn) < 0 && t.status !== "dropped"));
	const PR_TONE = { open: "text-fg", merged: "text-accent-text", closed: "text-fg-muted" } as const;

	// ── Linked: the open task's and the cycle's links, attachments and comments ──
	const allTasks = $derived([...(plan?.tasks ?? []), ...(plan?.backlog ?? [])]);
	const taskItems = $derived(kindItems("task", "Tasks", allTasks.map((t) => ({ id: t.id, title: `${t.ref} ${t.title}` }))));
	const cycleItems = $derived(kindItems("cycle", "Cycles", [...(plan?.cycles ?? []), ...(plan?.archived ?? [])].map((c) => ({ id: c.id, title: c.name }))));
	const ownItems = $derived([...taskItems, ...cycleItems]);
	const titles = (key: string) => titleIn(ownItems)(key);
	const openedTask = $derived(allTasks.find((t) => t.id === opened) ?? null);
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
	/** A task or cycle opens here; anything else on its own page. */
	function openLinked(row: LinkedRow) {
		const at = row.key.indexOf(":");
		const kind = row.key.slice(0, at);
		const id = row.key.slice(at + 1);
		const task = kind === "task" ? allTasks.find((t) => t.id === id) : undefined;
		if (task) {
			opened = task.id;
			edit = { title: task.title, body: task.body ?? "" };
			return;
		}
		if (kind === "cycle" && plan && [...plan.cycles, ...plan.archived].some((c) => c.id === id)) return void plan.select(id);
		void goto(entityHref(row.key, base));
	}
</script>

{#snippet taskRow(task: TaskDto)}
	<div class="flex flex-col gap-1 rounded-panel border border-line bg-surface p-2" data-plan-task={task.ref}>
		<button type="button" class="flex items-start gap-2 text-left" onclick={() => toggle(task)}>
			<span class="text-small text-fg-muted tabular-nums">{task.ref}</span>
			<span class={cx("min-w-0 flex-1 text-body text-fg", task.status === "done" && "line-through decoration-1", task.status === "dropped" && "text-fg-muted line-through")}>{task.title}</span>
			{#if task.assignee}<Avatar name={task.assignee.name} seed={task.assignee.id} size={18} />{/if}
		</button>
		{#if task.project}
			<a class="flex flex-wrap items-center gap-1.5 text-small text-fg-muted hover:text-fg" href={`${base}/c/${task.project.slug}`} data-plan-task-project>
				<Icon name="layers" size={12} />{task.project.title} · {task.project.status}{#if task.project.agentState !== "idle"} · {task.project.agentState}{/if}
				{#each task.project.pulls as pull (pull.number)}<span class={PR_TONE[pull.state]}>#{pull.number} {pull.state}</span>{/each}
			</a>
		{/if}
		{#if opened === task.id && plan}
			<div class="flex flex-col gap-2 border-t border-line pt-2" data-plan-task-detail>
				<TextField size="sm" ariaLabel="Title" value={edit.title} oninput={(value) => (edit.title = value)} onblur={() => edit.title.trim() && edit.title !== task.title && plan.updateTask(task, { title: edit.title.trim() })} />
				<TextArea rows={2} autosize ariaLabel="Notes" placeholder="Notes, links, mentions" value={edit.body} oninput={(value) => (edit.body = value)} onblur={() => edit.body !== (task.body ?? "") && plan.updateTask(task, { body: edit.body || null })} />
				<div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
					<Select size="sm" label="Status" value={task.status} options={statusOptions} onchange={(value) => plan.updateTask(task, { status: value as TaskStatus })} />
					<Select size="sm" label="Assignee" value={task.assignee?.id ?? ""} options={personOptions} onchange={(value) => plan.updateTask(task, { assigneeId: value || null })} />
					{#if task.cycleId && task.cycleId === cycle?.id}
						<Select size="sm" label="Week" value={weeks[weekIndex(weeks, task.plannedOn)]?.from ?? ""} options={weekOptions} onchange={(value) => plan.updateTask(task, { plannedOn: value || null })} />
						<Select size="sm" label="Goal" value={task.cycleGoalId ?? ""} options={goalOptions} onchange={(value) => plan.updateTask(task, { cycleGoalId: value || null })} />
					{/if}
					<Select size="sm" label="Cycle" value={task.cycleId ?? ""} options={moveOptions} onchange={(value) => plan.updateTask(task, { cycleId: value || null, plannedOn: null })} />
					<label class="flex flex-col gap-1 text-small text-fg-muted">Due<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" value={task.dueOn ?? ""} onchange={(event) => plan.updateTask(task, { dueOn: event.currentTarget.value || null })} /></label>
				</div>
				<div class="flex flex-wrap gap-2">
					{#if !task.project}<Button size="xs" variant="secondary" disabled={starting === task.id} onclick={() => startProject(task)}><Icon name="play" size={12} />Start a project</Button>{/if}
					<Button size="xs" variant="ghost" onclick={() => plan.removeTask(task)}><Icon name="trash-2" size={12} />Delete</Button>
				</div>
				{#if taskLinked?.key === `task:${task.id}`}
					<EntityLinkedPanel state={taskLinked} title={task.title} canEdit={session.canEdit} me={session.user.id} own={ownItems} onopen={openLinked} class="-mx-2 border-t border-line" />
				{/if}
			</div>
		{/if}
	</div>
{/snippet}

{#snippet adder(where: { cycleId?: string | null; plannedOn?: string | null; status?: TaskStatus }, label: string)}
	<form class="flex gap-1" onsubmit={(event) => (event.preventDefault(), addTask(where))}>
		<TextField size="sm" ariaLabel={label} placeholder={label} value={newTask} oninput={(value) => (newTask = value)} />
	</form>
{/snippet}

<div class="flex h-full min-h-0 flex-col overflow-auto bg-bg" data-plan-page>
	<PageHeader variant="bar" bold title={cycle?.name ?? "Plan"} description={cycle ? `${cycle.kind === "event" ? "Event" : "Cycle"} · ${cycle.startsOn} – ${cycle.endsOn}${cycle.archivedAt ? " · archived" : ""}` : "Cycles, goals and tasks"}>
		{#snippet action()}
			<div class="flex flex-wrap items-center gap-2 pane-compact:min-w-0 pane-compact:flex-nowrap">
				{#if cycleOptions.length}<Select size="sm" label="Cycle" hideLabel class="pane-compact:min-w-0 pane-compact:max-w-32" value={plan?.cycleId ?? ""} options={cycleOptions} onchange={(value) => plan?.select(value)} />{/if}
				<Button size="sm" variant="secondary" onclick={() => (making = making === "cycle" ? null : "cycle")} data-plan-new-cycle><Icon name="plus" size={14} /><span class="pane-compact:sr-only">Cycle</span></Button>
				<Button size="sm" variant="ghost" onclick={() => (making = making === "event" ? null : "event")}><Icon name="calendar" size={14} /><span class="pane-compact:sr-only">Event</span></Button>
				<Button size="sm" variant="ghost" onclick={() => (making = making === "import" ? null : "import")} data-plan-import><Icon name="upload" size={14} /><span class="pane-compact:sr-only">Import sheet</span></Button>
			</div>
		{/snippet}
	</PageHeader>

	{#if plan?.error}<p class="mx-6 mt-3 text-small text-danger-text max-sm:mx-4" role="alert">{plan.error}</p>{/if}

	{#if making}
		<form class="mx-6 mt-4 flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 max-sm:mx-4" onsubmit={(event) => (event.preventDefault(), make())} data-plan-make={making}>
			<div class="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
				<TextField size="sm" label="Name" placeholder={making === "event" ? "Offsite" : "Cycle 12"} value={draft.name} oninput={(value) => (draft.name = value)} />
				<label class="flex flex-col gap-1 text-small text-fg-muted">Starts<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.startsOn} /></label>
				<label class="flex flex-col gap-1 text-small text-fg-muted">Ends<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.endsOn} /></label>
			</div>
			{#if making === "import"}
				<TextArea rows={6} ariaLabel="Sprint sheet" placeholder={"Paste the sheet with its header row: Area, Goal, Driver, Contributors, Informed, Effort, Impact, and any date columns (key dates)"} value={draft.text} oninput={(value) => (draft.text = value)} />
			{:else if making === "cycle"}
				<p class="m-0 text-small text-fg-muted">Key dates start as COB, Onward, Code freeze and End; change them after.</p>
			{/if}
			<div class="flex gap-2">
				<Button size="sm" variant="primary" type="submit" disabled={!draft.name.trim() || draft.endsOn < draft.startsOn || (making === "import" && !draft.text.trim())}>{making === "import" ? "Import" : "Create"}</Button>
				<Button size="sm" variant="ghost" onclick={() => (making = null)}>Cancel</Button>
			</div>
		</form>
	{/if}

	<div class="flex flex-col gap-6 px-6 py-4 max-sm:px-4">
		{#if cycle && plan}
			<section class="flex flex-col gap-2" data-plan-dates>
				<div class="flex items-center gap-2">
					<h2 class="m-0 text-body font-semibold">Key dates</h2>
					<IconButton label="Edit key dates" size={24} onclick={() => editDates(cycle)}><Icon name="pencil" size={14} /></IconButton>
					<span class="flex-1"></span>
					{#if cycle.archivedAt}<Button size="xs" variant="ghost" onclick={() => plan.updateCycle(cycle.id, { archived: false })}>Restore</Button>{:else}<Button size="xs" variant="ghost" onclick={() => plan.updateCycle(cycle.id, { archived: true })}><Icon name="archive" size={12} />Archive</Button>{/if}
				</div>
				{#if editingDates}
					<div class="flex flex-col gap-2">
						{#each dates as date, i (i)}
							<div class="flex items-center gap-2">
								<TextField size="sm" ariaLabel="Key date name" value={date.label} oninput={(value) => (dates[i]!.label = value)} />
								<input type="date" aria-label="Day" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={dates[i]!.on} />
								<IconButton label="Remove" size={24} onclick={() => (dates = dates.filter((_, j) => j !== i))}><Icon name="x" size={14} /></IconButton>
							</div>
						{/each}
						<div class="flex gap-2">
							<Button size="xs" variant="ghost" onclick={() => (dates = [...dates, { label: "", on: cycle.endsOn }])}><Icon name="plus" size={12} />Key date</Button>
							<Button size="xs" variant="primary" onclick={() => saveDates(cycle)}>Save</Button>
							<Button size="xs" variant="ghost" onclick={() => (editingDates = false)}>Cancel</Button>
						</div>
					</div>
				{:else}
					<ol class="m-0 flex list-none flex-wrap gap-2 p-0">
						{#each cycle.milestones as m (m.label + m.on)}<li class={cx("rounded-panel border border-line px-2 py-1 text-small", m.on < now ? "text-fg-muted" : "text-fg")}><span class="font-medium">{m.label}</span> · {m.on}</li>{/each}
					</ol>
				{/if}
			</section>

			<section class="flex flex-col gap-2" data-plan-goals>
				<h2 class="m-0 text-body font-semibold">Goals <span class="font-normal text-fg-muted">· {cycle.done}/{cycle.all} tasks done</span></h2>
				<div class="overflow-x-auto">
					<table class="w-full border-collapse text-small">
						<thead class="text-left text-fg-muted"><tr><th class="py-1 pr-2 font-medium">Area</th><th class="py-1 pr-2 font-medium">Goal</th><th class="py-1 pr-2 font-medium">Driver</th><th class="py-1 pr-2 font-medium">Effort</th><th class="py-1 pr-2 font-medium">Impact</th><th class="py-1 pr-2 font-medium">Progress</th><th></th></tr></thead>
						<tbody>
							{#each cycle.goals as goal, i (goal.id)}
								<tr class="border-t border-line" data-plan-goal>
									<td class="py-1.5 pr-2 text-fg-muted">{goal.area}</td>
									<td class="py-1.5 pr-2 text-fg">{goal.title}{#if goal.contributors.length}<span class="text-fg-muted"> · with {goal.contributors.map((p) => p.name).join(", ")}</span>{/if}</td>
									<td class="py-1.5 pr-2"><Select size="sm" label="Driver" hideLabel value={goal.driver?.id ?? ""} options={personOptions} onchange={(value) => plan.updateGoal(goal.id, { driverId: value || null })} /></td>
									<td class="py-1.5 pr-2"><Select size="sm" label="Effort" hideLabel value={goal.effort ? String(goal.effort) : ""} options={SCORES} onchange={(value) => plan.updateGoal(goal.id, { effort: value ? Number(value) : null })} /></td>
									<td class="py-1.5 pr-2"><Select size="sm" label="Impact" hideLabel value={goal.impact ? String(goal.impact) : ""} options={SCORES} onchange={(value) => plan.updateGoal(goal.id, { impact: value ? Number(value) : null })} /></td>
									<td class="py-1.5 pr-2 tabular-nums" title={`${score(goal.effort)} effort`}>
										<div class="flex items-center gap-2"><div class="h-1.5 w-16 overflow-hidden rounded-panel bg-surface-active"><div class="h-full bg-accent" style:width={`${goal.all ? (100 * goal.done) / goal.all : 0}%`}></div></div>{goal.done}/{goal.all}</div>
									</td>
									<td class="py-1.5 whitespace-nowrap">
										<IconButton label="Move up" size={24} disabled={i === 0} onclick={() => plan.moveGoal(cycle, goal.id, -1)}><Icon name="chevron-up" size={14} /></IconButton>
										<IconButton label="Move down" size={24} disabled={i === cycle.goals.length - 1} onclick={() => plan.moveGoal(cycle, goal.id, 1)}><Icon name="chevron-down" size={14} /></IconButton>
										<IconButton label="Remove goal" size={24} onclick={() => plan.removeGoal(goal.id)}><Icon name="trash-2" size={14} /></IconButton>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<form class="flex flex-wrap items-end gap-2" onsubmit={(event) => (event.preventDefault(), addGoal(cycle))} data-plan-add-goal>
					<TextField size="sm" ariaLabel="Area" placeholder="Area (Frontend)" value={goalDraft.area} oninput={(value) => (goalDraft.area = value)} />
					<TextField size="sm" ariaLabel="Goal" placeholder="Goal" value={goalDraft.title} oninput={(value) => (goalDraft.title = value)} />
					<Select size="sm" label="Driver" hideLabel placeholder="Driver" value={goalDraft.driverId} options={personOptions} onchange={(value) => (goalDraft.driverId = value)} />
					<Button size="sm" variant="secondary" type="submit" disabled={!goalDraft.area.trim() || !goalDraft.title.trim()}>Add goal</Button>
				</form>
			</section>

			{#if cycleLinked?.key === `cycle:${cycle.id}`}
				<section class="flex max-w-3xl flex-col gap-2" data-plan-cycle-linked>
					<h2 class="m-0 text-body font-semibold">Linked</h2>
					<EntityLinkedPanel state={cycleLinked} title={cycle.name} canEdit={session.canEdit} me={session.user.id} own={ownItems} onopen={openLinked} class="rounded-panel border border-line" />
				</section>
			{/if}
		{:else if plan?.loaded}
			<EmptyState size="page" title="No cycle yet">Make a cycle (or an event) with its key dates, or import your sprint sheet. Tasks without a cycle wait in the Backlog.</EmptyState>
		{/if}

		<section class="flex flex-col gap-3">
			<Segmented label="View" value={view} onchange={(value) => (view = value as View)} items={[...(cycle ? [{ value: "weeks", label: "Weeks" }, { value: "board", label: "Board" }] : []), { value: "backlog", label: `Backlog · ${plan?.backlog.length ?? 0}` }]} />

			{#if view === "weeks" && cycle && plan}
				{#if weeks.length}
					<div class="flex gap-3 overflow-x-auto pb-2" data-plan-weeks>
						{#each weeks as week (week.from)}
							{@const tasks = plan.tasks.filter((t) => weekIndex([week], t.plannedOn) === 0 && t.status !== "dropped")}
							{@const done = week.past ? doneIn(plan.tasks, week) : null}
							<div class={cx("flex w-64 flex-none flex-col gap-2 rounded-panel border p-2", week.current ? "border-accent" : "border-line", week.past && "bg-surface")} data-plan-week={week.from} data-current={week.current || undefined}>
								<div class="flex items-baseline gap-2"><span class="text-body font-semibold">{week.label}</span><span class="text-small text-fg-muted">{week.from.slice(5)} – {week.to.slice(5)}</span>{#if week.current}<span class="text-small text-accent-text">This week</span>{/if}</div>
								{#each week.milestones as m (m.label)}<div class="rounded-panel bg-surface-active px-2 py-0.5 text-small" data-plan-milestone><Icon name="target" size={12} /> {m.label} · {m.on.slice(5)}</div>{/each}
								{#each tasks as task (task.id)}{@render taskRow(task)}{/each}
								{#if done && (done.tasks.length || done.pulls.length)}
									<div class="flex flex-col gap-1 border-t border-line pt-2 text-small text-fg-muted" data-plan-week-done>
										<span>Done: {done.tasks.map((t) => t.ref).join(", ") || "—"}</span>
										{#each done.pulls as pull (pull.url)}<a class="hover:text-fg" href={pull.url} target="_blank" rel="noreferrer"><Icon name="git-merge" size={12} /> #{pull.number} merged · {pull.task}</a>{/each}
									</div>
								{/if}
								{#if !week.past}{@render adder({ cycleId: cycle.id, plannedOn: week.from < now && week.current ? now : week.from }, "Add a task")}{/if}
							</div>
						{/each}
						<div class="flex w-64 flex-none flex-col gap-2 rounded-panel border border-dashed border-line p-2" data-plan-unplanned>
							<span class="text-body font-semibold">Not in a week</span>
							{#each unplanned as task (task.id)}{@render taskRow(task)}{/each}
							{@render adder({ cycleId: cycle.id }, "Add a task")}
						</div>
					</div>
				{:else}
					<div class="flex flex-col gap-2" data-plan-event-tasks>
						{#each plan.tasks as task (task.id)}{@render taskRow(task)}{/each}
						{@render adder({ cycleId: cycle.id }, "Add a task")}
					</div>
				{/if}
			{:else if view === "board" && cycle && plan}
				<div class="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1" data-plan-board>
					{#each BOARD as status (status)}
						<div class="flex flex-col gap-2 rounded-panel border border-line p-2" data-plan-column={status}>
							<span class="text-body font-semibold">{STATUS_LABEL[status]} <span class="font-normal text-fg-muted">{plan.tasks.filter((t) => t.status === status).length}</span></span>
							{#each plan.tasks.filter((t) => t.status === status) as task (task.id)}{@render taskRow(task)}{/each}
							{#if status === "todo"}{@render adder({ cycleId: cycle.id, status }, "Add a task")}{/if}
						</div>
					{/each}
				</div>
			{:else if plan}
				<div class="flex max-w-3xl flex-col gap-2" data-plan-backlog>
					{#each plan.backlog as task (task.id)}{@render taskRow(task)}{:else}<p class="m-0 text-small text-fg-muted">Nothing in the backlog.</p>{/each}
					{@render adder({ cycleId: null }, "Add to the backlog")}
				</div>
			{/if}
		</section>
	</div>
</div>
