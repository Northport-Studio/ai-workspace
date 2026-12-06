<script lang="ts">
	/*
	 * A cycle's goals as cards: area, effort · impact, driver, title and progress. A card filters the tasks below to that
	 * goal (again to show all). "+ Goal" adds one inline; a card's menu edits or removes it.
	 */
	import type { CycleGoalDto } from "@yard/shared/contract";
	import { Avatar, Button, Icon, IconButton, Menu, MenuItem, Select, TextField, cx } from "@yard/shared/ui";

	export interface GoalDraft {
		area: string;
		title: string;
		driverId: string | null;
		effort: number | null;
		impact: number | null;
	}
	interface Props {
		goals: CycleGoalDto[];
		selectedId: string | null;
		people: { userId: string; name: string }[];
		canEdit: boolean;
		onselect: (id: string | null) => void;
		onadd: (goal: GoalDraft) => Promise<boolean>;
		onsave: (id: string, goal: GoalDraft) => void;
		onremove: (id: string) => void;
	}
	let { goals, selectedId, people, canEdit, onselect, onadd, onsave, onremove }: Props = $props();

	const SCORES = [{ value: "", label: "—" }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}/5` }))];
	const personOptions = $derived([{ value: "", label: "No driver" }, ...people.map((p) => ({ value: p.userId, label: p.name }))]);
	const blank = (): GoalDraft => ({ area: "", title: "", driverId: null, effort: null, impact: null });

	/** `new` while adding, a goal's id while editing it. */
	let editing = $state<string | null>(null);
	let draft = $state<GoalDraft>(blank());
	let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);

	function edit(goal: CycleGoalDto) {
		draft = { area: goal.area, title: goal.title, driverId: goal.driver?.id ?? null, effort: goal.effort, impact: goal.impact };
		editing = goal.id;
	}
	async function save() {
		const goal = { ...draft, area: draft.area.trim(), title: draft.title.trim() };
		if (!goal.area || !goal.title) return;
		if (editing === "new") {
			if (await onadd(goal)) draft = { ...blank(), area: goal.area };
		} else if (editing) {
			onsave(editing, goal);
			editing = null;
		}
	}
	const score = (goal: CycleGoalDto) => [goal.effort ? `E${goal.effort}` : null, goal.impact ? `I${goal.impact}` : null].filter(Boolean).join(" · ");
</script>

<section class="flex flex-col gap-2" data-plan-goals>
	<div class="flex items-center gap-2">
		<h2 class="m-0 text-body font-semibold">Goals</h2>
		<span class="text-small text-fg-muted">{goals.length ? `${goals.length} · ${selectedId ? "showing one goal's tasks" : "click one to see its tasks"}` : "none yet"}</span>
		{#if selectedId}<Button size="xs" variant="ghost" onclick={() => onselect(null)}>Show all</Button>{/if}
	</div>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
		{#each goals as goal (goal.id)}
			<div class={cx("relative flex min-w-0 flex-col gap-1.5 rounded-panel border bg-surface p-2.5", selectedId === goal.id ? "border-accent-text" : "border-line")} data-plan-goal={goal.area}>
				<button type="button" class="absolute inset-0 rounded-panel" aria-label={`${selectedId === goal.id ? "Show all tasks" : "Show tasks for"} ${goal.title}`} aria-pressed={selectedId === goal.id} onclick={() => onselect(selectedId === goal.id ? null : goal.id)}></button>
				<div class="flex items-center gap-2">
					<span class="truncate text-small text-fg-muted">{goal.area}</span>
					<span class="flex-1"></span>
					{#if score(goal)}<span class="text-small whitespace-nowrap text-fg-muted" title={`Effort ${goal.effort ?? "—"}/5 · impact ${goal.impact ?? "—"}/5`}>{score(goal)}</span>{/if}
					{#if goal.driver}<span title={goal.driver.name}><Avatar name={goal.driver.name} seed={goal.driver.id} size={20} /></span>{/if}
					{#if canEdit}
						<span class="relative"><IconButton label={`More for ${goal.title}`} size={20} onclick={(event: MouseEvent) => (menu = { id: goal.id, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={14} /></IconButton></span>
					{/if}
				</div>
				<span class="truncate text-small font-medium text-fg">{goal.title}</span>
				<div class="flex items-center gap-2">
					<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active"><div class="h-full bg-accent" style:width={`${goal.all ? (100 * goal.done) / goal.all : 0}%`}></div></div>
					<span class="text-small text-fg-muted tabular-nums">{goal.done}/{goal.all}</span>
				</div>
			</div>
		{/each}
		{#if canEdit && editing !== "new"}
			<button type="button" class="flex min-h-20 items-center justify-center gap-1.5 rounded-panel border border-dashed border-line-strong px-4 text-small text-fg-muted hover:text-fg" onclick={() => ((draft = blank()), (editing = "new"))} data-plan-add-goal><Icon name="plus" size={14} />Goal</button>
		{/if}
	</div>
	{#if editing}
		<form class="flex flex-wrap items-end gap-2" onsubmit={(event) => (event.preventDefault(), save())} data-plan-goal-form>
			<TextField size="sm" ariaLabel="Area" placeholder="Area (Frontend)" value={draft.area} oninput={(value) => (draft.area = value)} />
			<TextField size="sm" ariaLabel="Goal" placeholder="Goal" value={draft.title} oninput={(value) => (draft.title = value)} />
			<Select size="sm" label="Driver" hideLabel value={draft.driverId ?? ""} options={personOptions} onchange={(value) => (draft.driverId = value || null)} />
			<Select size="sm" label="Effort" hideLabel placeholder="Effort" value={draft.effort ? String(draft.effort) : ""} options={SCORES} onchange={(value) => (draft.effort = value ? Number(value) : null)} />
			<Select size="sm" label="Impact" hideLabel placeholder="Impact" value={draft.impact ? String(draft.impact) : ""} options={SCORES} onchange={(value) => (draft.impact = value ? Number(value) : null)} />
			<Button size="sm" variant="primary" type="submit" disabled={!draft.area.trim() || !draft.title.trim()}>{editing === "new" ? "Add goal" : "Save"}</Button>
			<Button size="sm" variant="ghost" onclick={() => (editing = null)}>{editing === "new" ? "Done" : "Cancel"}</Button>
		</form>
	{/if}
</section>

{#if menu}
	{@const goal = goals.find((g) => g.id === menu?.id)}
	<Menu anchor={menu.anchor} onclose={() => (menu = null)}>
		{#if goal}
			<MenuItem icon="pencil" onselect={() => edit(goal)}>Edit</MenuItem>
			<MenuItem icon="trash" tone="danger" onselect={() => onremove(goal.id)}>Remove</MenuItem>
		{/if}
	</Menu>
{/if}
