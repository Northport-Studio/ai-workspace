<script lang="ts">
	/*
	 * The Plan tab of a project's page: the steps of its plan (`ProjectProgress`, with Answer on a step that waits)
	 * beside its acceptance criteria, under one filter and one search for both. The criteria narrow further by priority
	 * (Must, Should, Nice to have) and by #tag (chips, or `#tag` in the search), and are grouped by their area (the spec's
	 * `###` under Acceptance criteria), by priority, or by state; area and priority groups fold. Narrowed to the open
	 * must-haves, the list says they hold up the merge and counts each tag's open criteria. An open criterion can be skipped from
	 * its ⋯ menu ("Skip this criterion?", a popover beside it, a bottom sheet on a phone); a skipped one is greyed and
	 * can be restored. On a phone the two lists are one at a time, picked with Steps | Criteria.
	 */
	import { Button, Dot, Icon, IconButton, Menu, MenuItem, PlanBar, Popover, Segmented, Sheet, TextArea, TextField } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import ProjectProgress from "./ProjectProgress.svelte";
	import CriteriaTiles from "./CriteriaTiles.svelte";
	import CriterionMarks from "./CriterionMarks.svelte";
	import { projectPlan, statusCriteria } from "./progress.ts";
	import { criteriaRows, criteriaSummary, filterCriteria, groupCriteria, type CriterionRow, type SpecOutline } from "./project-page.ts";
	import type { CriterionPriority } from "@yard/shared";
	import { holdingWords } from "@yard/shared/ui/app/container-status.ts";

	interface Props {
		container: ContainerDto;
		/** Met and total right now: the open spec's, else the project's. */
		criteria: { done: number; total: number };
		/** The spec's checklist, empty until it has been read. */
		outline: SpecOutline["criteria"];
		/** The steps beside the criteria; below it, the criteria under the steps. */
		columns: boolean;
		phone: boolean;
		/** May skip and restore criteria. */
		canEdit: boolean;
		busy: boolean;
		/** Set when the address asks for what holds the merge; a new value narrows the lists to it again. */
		narrowAsk?: number | null;
		onanswer: () => void;
		/** Resolves to whether it was skipped. */
		onskip: (text: string, reason: string) => Promise<boolean>;
		onrestore: (text: string) => void;
		/** Open criteria that hold up the merge (`openCriteria()`): 0 when none do, it was accepted, or it is not done. */
		holding?: number;
		/** "Continue working": the agent takes the open criteria on. */
		oncontinue?: () => void;
		/** "Accept as is": merging no longer waits for them. */
		onaccept?: () => void;
		continuing?: boolean;
		accepting?: boolean;
		/** A request about the project is in flight: the strip's buttons wait. */
		acting?: boolean;
	}

	let { container, criteria, outline, columns, phone, canEdit, busy, narrowAsk = null, onanswer, onskip, onrestore, holding = 0, oncontinue, onaccept, continuing = false, accepting = false, acting = false }: Props = $props();

	type Filter = "all" | "open" | "needs" | "done";
	let filter = $state<Filter>("all"); // ui-state: the filter picked
	let query = $state(""); // ui-state: the search field's text
	/** On a phone: which list shows. */
	let list = $state<"steps" | "criteria">("steps"); // ui-state: the list shown on a phone

	const plan = $derived(projectPlan(container));
	const steps = $derived(plan?.steps ?? []);
	const rows = $derived(criteriaRows(outline, container.criteria));
	const isOpen = (row: CriterionRow) => row.state === "open" || row.state === "blocked";
	const counts = $derived({
		all: steps.length + rows.length,
		open: steps.filter((step) => step.status !== "done").length + rows.filter(isOpen).length,
		needs: steps.filter((step) => step.status === "blocked").length,
		done: steps.filter((step) => step.status === "done").length + rows.filter((row) => row.state === "met").length,
	});
	const FILTERS: { value: Filter; label: string }[] = [
		{ value: "all", label: "Everything" },
		{ value: "open", label: "Open" },
		{ value: "needs", label: "Needs you" },
		{ value: "done", label: "Done" },
	];

	// ── Narrowing the criteria ─────────────────────────────────────────
	let priority = $state<CriterionPriority | "all">("all"); // ui-state: the filter picked
	let tags = $state<string[]>([]); // ui-state: the filter picked
	let groupBy = $state<"area" | "priority" | "none">("area"); // ui-state: the grouping picked
	/** Groups folded shut, by id. */
	let folded = $state<string[]>([]); // ui-state: the groups folded shut

	const summary = $derived(criteriaSummary(rows, outline.length > 0, container.criteria));
	const allTags = $derived(summary.tags.map((t) => t.tag));
	const shownRows = $derived(filterCriteria(rows, { state: filter, priority, tags, query }));
	/** Grouping by priority is offered only when the spec ranks its criteria. */
	const by = $derived(groupBy === "priority" && !summary.ranked ? "area" : groupBy);
	const groups = $derived(groupCriteria(shownRows, rows, by));
	const narrowed = $derived(filter !== "all" || priority !== "all" || tags.length > 0 || query.trim() !== "");
	/** The open must-haves only: what holds up the merge. */
	const mustView = $derived(summary.ranked && filter === "open" && priority === "must" && tags.length === 0 && !query.trim());
	const PRIORITIES: { value: CriterionPriority | "all"; label: string }[] = [
		{ value: "all", label: "All" },
		{ value: "must", label: "Must" },
		{ value: "should", label: "Should" },
		{ value: "nice", label: "Nice to have" },
	];
	const priorityCount = (value: CriterionPriority | "all") => (value === "all" ? rows.length : summary.priorities[value].total);
	const toggleTag = (tag: string) => (tags = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
	const toggleGroup = (id: string) => (folded = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id]);
	function clearFilters() {
		filter = "all";
		priority = "all";
		tags = [];
		query = "";
	}
	// Arriving from "Review criteria": the open must-haves (every open criterion, in a spec that does not rank them).
	$effect(() => {
		if (narrowAsk === null) return;
		filter = "open";
		priority = summary.ranked ? "must" : "all";
		tags = [];
		query = "";
		list = "criteria";
	});
	const CHIP = "inline-flex h-7 flex-none items-center whitespace-nowrap rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh) max-sm:h-11";
	const skipped = $derived(rows.filter((row) => row.state === "skipped").length);
	const left = $derived(Math.max(0, criteria.total - criteria.done - skipped));
	const width = (n: number) => (criteria.total > 0 ? (n / criteria.total) * 100 : 0);
	const check = $derived(container.criteria.lastCheck);

	// ── Skipping one ───────────────────────────────────────────────────
	/** The ⋯ menu of an open criterion, while it is open. */
	let menu = $state.raw<{ text: string; anchor: HTMLElement } | null>(null); // ui-state: the menu that is open
	/** "Skip this criterion?", while it is asked. */
	let asking = $state.raw<{ text: string; anchor: HTMLElement } | null>(null); // ui-state: the skip question is open
	let reason = $state(""); // ui-state: the skip reason's draft
	async function confirmSkip() {
		if (!asking) return;
		if (await onskip(asking.text, reason)) {
			asking = null;
			reason = "";
		}
	}
	const cancelSkip = () => ((asking = null), (reason = ""));

	const ICON = { met: "check-circle", open: "circle", blocked: "alert", skipped: "minus" } as const;
	const TONE = { met: "text-ok-text", open: "text-(--text-2)", blocked: "text-warn-text", skipped: "text-(--text-2)" } as const;
	const WORD = { met: "Met", open: "Open", blocked: "Blocked by the base branch", skipped: "Skipped" } as const;
	const EXPLAIN = "The agent stops working on it. It counts as skipped, not met: the report and the pull request say so, and merging no longer waits for it.";
</script>

<div class="flex min-w-0 flex-col gap-3" data-plan-tab>
	<div class={["flex min-w-0 gap-2", phone ? "flex-col" : "flex-wrap items-center"]}>
		<div class="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-plan-filter>
			<Segmented items={FILTERS.map((item) => ({ value: item.value, label: item.value === "all" ? item.label : `${item.label} ${counts[item.value]}` }))} value={filter} label="Show" onchange={(value) => (filter = value as Filter)} />
		</div>
		{#if summary.ranked}
			<div class="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-plan-priority>
				<Segmented items={PRIORITIES.map((item) => ({ value: item.value, label: `${item.label} ${priorityCount(item.value)}` }))} value={priority} label="Priority" onchange={(value) => (priority = value as CriterionPriority | "all")} />
			</div>
		{/if}
		<span class="flex-1 max-sm:hidden"></span>
		<TextField type="search" size={phone ? "lg" : "sm"} placeholder="Find a step, criterion or #tag…" value={query} class={phone ? "w-full" : "w-[280px]"} oninput={(value) => (query = value)} />
		{#if phone}
			<div data-plan-switch>
				<Segmented items={[{ value: "steps", label: `Steps ${plan ? `${plan.done}/${plan.total}` : ""}`.trim() }, { value: "criteria", label: `Criteria ${criteria.done}/${criteria.total}` }]} value={list} label="List" onchange={(value) => (list = value as "steps" | "criteria")} />
			</div>
		{/if}
	</div>

	{#if (allTags.length || rows.length) && (!phone || list === "criteria")}
		<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2" data-plan-criteria-filters>
			{#if allTags.length}
				<div class="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto [scrollbar-width:none] max-sm:basis-full [&::-webkit-scrollbar]:hidden" role="group" aria-label="Tags" data-plan-tags>
					<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Tags</span>
					{#each allTags as tag (tag)}
						{@const on = tags.includes(tag)}
						<button type="button" class={[CHIP, on ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-bg-subtle text-(--text-2) hover:text-fg"]} aria-pressed={on} data-plan-tag={tag} onclick={() => toggleTag(tag)}>#{tag}</button>
					{/each}
				</div>
			{/if}
			<span class="flex-1 max-sm:hidden"></span>
			<div class="flex flex-none items-center gap-2" data-plan-group-by>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Group by</span>
				<Segmented items={[{ value: "area", label: "Area" }, ...(summary.ranked ? [{ value: "priority", label: "Priority" }] : []), { value: "none", label: "None" }]} value={by} label="Group by" onchange={(value) => (groupBy = value as "area" | "priority" | "none")} />
			</div>
		</div>
	{/if}

	<div class={["grid min-w-0 items-start gap-4", columns && !phone ? "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "grid-cols-1"]}>
		{#if !phone || list === "steps"}
			<div class="min-w-0 text-(length:--text-md)/(--lh)" data-plan-steps>
				<ProjectProgress {container} {onanswer} {filter} {query} bare />
			</div>
		{/if}
		{#if !phone || list === "criteria"}
			<section class="flex min-w-0 flex-col rounded-(--r-3) border border-line bg-(--panel)" aria-label="Acceptance criteria" data-plan-criteria={`${criteria.done}/${criteria.total}`} data-plan-skipped={skipped}>
				<div class="flex min-h-11 flex-wrap items-center gap-x-2 border-b border-line py-1 pl-4 pr-4">
					<h2 class="m-0 min-w-0 flex-1 text-(length:--text-md)/(--lh) font-bold text-fg">Acceptance criteria</h2>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-plan-criteria-count>{#if mustView}Open must-haves · {shownRows.length} of {criteria.total}{:else}{criteria.done} of {criteria.total} met{skipped ? ` · ${skipped} skipped` : ""}{by === "area" && groups.length > 1 ? " · grouped by area" : ""}{/if}</span>
				</div>
				<div class="flex min-w-0 flex-col gap-3 p-4">
					{#if holding > 0 && criteria.total > 0}
						<div class="flex min-w-0 flex-col gap-2 rounded-(--r-2) bg-warn-bg px-2.5 py-2 text-(length:--text-sm)/(--lh) text-warn-text" role="group" aria-label="Open criteria" data-plan-holding={holding} data-plan-must-note={mustView ? "" : undefined}>
							<p class="m-0 flex items-start gap-2">
								<Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />
								<span><b class="font-semibold">{holdingWords(holding, statusCriteria(container))} {holding === 1 ? "holds" : "hold"} up the merge.</b> Continue working to let the agent take {holding === 1 ? "it" : "them"} on, or accept the project as it is.</span>
							</p>
							{#if canEdit && oncontinue && onaccept}
								<div class={["flex gap-2", phone ? "flex-col" : "flex-wrap pl-6"]} data-plan-holding-actions>
									<Button variant="secondary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} loading={continuing} disabled={acting} onclick={() => oncontinue()}>Continue working</Button>
									<Button variant="secondary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} loading={accepting} disabled={acting} onclick={() => onaccept()}>Accept as is</Button>
								</div>
							{/if}
						</div>
					{/if}
					{#if criteria.total === 0}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The spec has no acceptance criteria.</p>
					{:else if mustView && holding > 0}
						<!-- The strip above says what holds the merge and what to do about it. -->
					{:else if mustView}
						<p class="m-0 flex items-start gap-2 rounded-(--r-2) bg-warn-bg px-2.5 py-2 text-(length:--text-sm)/(--lh) text-warn-text" data-plan-must-note>
							<Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />
							<span><b class="font-semibold">These hold up the merge.</b> The agent works on them first; everything else is should or nice to have.</span>
						</p>
					{:else if summary.ranked}
						<CriteriaTiles priorities={summary.priorities} />
					{:else}
						<span class="flex h-2 overflow-hidden rounded-(--r-2) bg-(--press)" role="img" aria-label="{criteria.done} met, {skipped} skipped, {left} open">
							<span class="block h-full bg-ok" style="width:{width(criteria.done)}%"></span>
							<span class="block h-full bg-line-strong" style="width:{width(skipped)}%"></span>
						</span>
						<span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
							<span class="inline-flex items-center gap-1.5"><Dot tone="ok" />{criteria.done} met</span>
							{#if skipped}<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-line-strong" aria-hidden="true"></span>{skipped} skipped</span>{/if}
							<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-(--press)" aria-hidden="true"></span>{left} open</span>
						</span>
					{/if}
					{#if check}
						<p class={["m-0 min-w-0 text-(length:--text-sm)/(--lh) [overflow-wrap:anywhere]", check.ok ? "text-(--text-2)" : "text-danger-text"]}>
							Last check <span class="font-mono">{check.command}</span>, {check.ok ? "passed" : `failed with exit code ${check.exitCode}`}, {relativeTime(check.at)}
						</p>
					{/if}
					{#each groups as group (group.id)}
						{@const shut = folded.includes(group.id)}
						{@const folds = by !== "none" && !mustView}
						<div class="flex min-w-0 flex-col gap-0.5" data-criteria-group={group.id}>
							{#if mustView}
								<!-- The open must-haves read as one list: each row says its area. -->
							{:else if folds}
								<h3 class="m-0 flex min-w-0 items-center gap-2 border-t border-line pt-2.5 pb-1 text-(length:--text-md)/(--lh) first-of-type:border-t-0" data-criteria-group-head>
									<button type="button" class="flex min-h-7 min-w-0 flex-1 items-center gap-2 border-none bg-transparent p-0 text-left text-fg max-sm:min-h-11" aria-expanded={!shut} onclick={() => toggleGroup(group.id)}>
										<Icon name={shut ? "chevron-right" : "chevron-down"} size={16} class="flex-none text-(--text-2)" />
										<span class="min-w-0 font-semibold [overflow-wrap:anywhere]">{group.label}</span>
										<span class="flex-none text-(length:--text-sm)/(--lh) font-normal tabular-nums text-(--text-2)">{group.done} of {group.total} met</span>
										{#if group.mustOpen && summary.ranked && by === "area"}<span class="inline-flex h-6 flex-none items-center rounded-(--r-2) bg-danger-bg px-2 text-(length:--text-sm)/(--lh) font-medium text-danger-text">{group.mustOpen} must open</span>{/if}
									</button>
									<span class="w-20 flex-none max-sm:hidden"><PlanBar done={group.done} total={group.total} unit="criteria" size="sm" /></span>
								</h3>
							{:else}
								<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">{group.label} <span class="font-normal text-(--text-2)">{group.rows.length}</span></h3>
							{/if}
							{#if !shut || !folds}
							<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
								{#each group.rows as row, i (i)}
									<li class={["flex items-start gap-2 rounded-(--r-2) px-1 py-1 text-(length:--text-md)/(--lh) max-sm:flex-wrap", asking?.text === row.text && "bg-(--press)"]} data-criterion={row.state} data-criterion-priority-row={row.priority}>
										<Icon name={ICON[row.state]} size={18} class="mt-0.5 flex-none {TONE[row.state]}" label={WORD[row.state]} />
										<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", row.state === "skipped" && "text-(--text-2)"]}>
											{row.text}
											{#if row.reason}<span class={["block text-(length:--text-sm)/(--lh)", row.state === "blocked" ? "text-warn-text" : "text-(--text-2)"]}>Open: {row.reason}</span>{/if}
											{#if row.skip}<span class="block text-(length:--text-sm)/(--lh) text-(--text-2)">Skipped{row.skip.by ? ` by ${row.skip.by}` : ""}{row.skip.reason ? `: ${row.skip.reason}` : ""}</span>{/if}
										</span>
										<span class="max-w-[45%] max-sm:order-last max-sm:max-w-full max-sm:basis-full max-sm:pl-[26px]">
											<CriterionMarks priority={row.priority} area={by === "area" && !mustView ? null : row.area} tags={row.tags} ranked={summary.ranked && by !== "priority"} />
										</span>
										{#if canEdit && isOpen(row)}
											<span class="flex flex-none" data-criterion-menu>
												<IconButton label="More for this criterion" size={phone ? 44 : 28} variant="bare" disabled={busy} onclick={(event) => (menu = { text: row.text, anchor: event.currentTarget as HTMLElement })}><Icon name="ellipsis" size={16} /></IconButton>
											</span>
										{:else if canEdit && row.state === "skipped"}
											<span class="flex flex-none" data-criterion-restore><Button variant="ghost" size="sm" disabled={busy} onclick={() => onrestore(row.text)}>Restore</Button></span>
										{/if}
									</li>
								{/each}
							</ul>
							{/if}
						</div>
					{:else}
						{#if criteria.total > 0}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-criteria-none>{filter === "needs" ? "No criterion waits on you." : "No criterion matches."}</p>{/if}
					{/each}
					{#if narrowed && criteria.total > 0}
						<button type="button" class="min-h-6 self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-plan-clear onclick={clearFilters}>Clear filters</button>
					{/if}
					{#if mustView && summary.tags.length}
						<div class="flex flex-col gap-1.5" data-plan-tag-counts>
							<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">By tag <span class="font-normal text-(--text-2)">open of all</span></h3>
							<div class="flex flex-wrap gap-1.5">
								{#each summary.tags as t (t.tag)}
									<button type="button" class={[CHIP, "border-line bg-bg-subtle text-(--text-2) hover:text-fg"]} data-plan-tag-count={t.tag} onclick={() => ((priority = "all"), (tags = [t.tag]))}>#{t.tag} {t.open}/{t.total}</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			</section>
		{/if}
	</div>
</div>

{#if menu}
	<Menu anchor={menu?.anchor ?? null} placement="bottom-end" width={200} label="Criterion" onclose={() => (menu = null)}>
		<MenuItem
			onselect={() => {
				const picked = menu;
				menu = null;
				asking = picked;
			}}>Skip criterion…</MenuItem
		>
	</Menu>
{/if}

{#snippet skipForm()}
	{#if asking}
		<div class="flex flex-col gap-3" data-skip-criterion>
			<p class="m-0 text-(length:--text-md)/(--lh) text-fg [overflow-wrap:anywhere]">“{asking?.text}”</p>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{EXPLAIN}</p>
			<TextArea value={reason} label="Why (optional)" placeholder="Why (optional), e.g. it comes in a later release" rows={2} oninput={(value) => (reason = value)} />
			<div class={["flex gap-2", phone ? "flex-col-reverse" : "justify-end"]}>
				<Button variant="secondary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} onclick={cancelSkip}>Cancel</Button>
				<Button variant="primary" size={phone ? "lg" : "sm"} class={phone ? "w-full" : ""} loading={busy} onclick={() => void confirmSkip()}>Skip criterion</Button>
			</div>
		</div>
	{/if}
{/snippet}

{#if asking}
	{#if phone}
		<Sheet title="Skip this criterion?" placement="bottom" onclose={cancelSkip}>{@render skipForm()}</Sheet>
	{:else}
		<Popover anchor={asking?.anchor ?? null} placement="bottom-end" width={340} label="Skip this criterion?" onclose={cancelSkip}>
			<h3 class="m-0 mb-2 text-(length:--text-md)/(--lh) font-bold">Skip this criterion?</h3>
			{@render skipForm()}
		</Popover>
	{/if}
{/if}
