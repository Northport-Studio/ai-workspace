<script lang="ts">
	/*
	 * The Criteria card of a project's page, beside Progress: how much of what matters is met. For a spec that ranks its
	 * criteria, a tile per priority (Must, Should, Nice to have) with its met count, a verdict (open must-haves hold up the
	 * merge; open shoulds and nice-to-haves do not), the last check the agent ran, each area with its met count, and the
	 * open must-haves (or, once none is open, what is still open). A spec without priorities keeps the one bar and its
	 * criteria folded to the open ones. Read from the spec's text when it is open (`criteria` and `outline` from the
	 * page), else from what the project reports.
	 */
	import { Icon, PageCard, PlanBar } from "@yard/shared/ui";
	import { CRITERION_PRIORITIES } from "@yard/shared";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import CriterionMarks, { BADGE, PRIORITY_LABEL, PRIORITY_TONE } from "./CriterionMarks.svelte";
	import { countLeft, criteriaRows, criteriaSummary, criteriaVerdict, criteriaWindow, openToList, type CriterionRow, type SpecOutline } from "./project-page.ts";

	interface Props {
		container: ContainerDto;
		/** Met and total right now: the open spec's, else the project's. */
		criteria: { done: number; total: number };
		/** The spec's checklist, empty until it has been read. */
		outline: SpecOutline["criteria"];
		/** "Open the spec". */
		onspec: () => void;
	}

	let { container, criteria, outline, onspec }: Props = $props();

	const rows = $derived(criteriaRows(outline, container.criteria));
	const summary = $derived(criteriaSummary(rows, outline.length > 0, container.criteria));
	const verdict = $derived(criteriaVerdict(summary, rows));
	const listed = $derived(openToList(rows));
	/** The areas the spec names; one unnamed area is no table. */
	const areas = $derived(summary.areas.some((area) => area.name) ? summary.areas : []);
	let all = $state(false);
	const shown = $derived(all ? { rows, more: 0 } : criteriaWindow(rows));
	const check = $derived(container.criteria.lastCheck);
	const commits = (shas: Record<string, string>) => Object.entries(shas).map(([repo, sha]) => `${repo} ${sha.slice(0, 7)}`).join(", ");

	const ICON = { met: "check-circle", open: "circle", blocked: "alert", skipped: "minus" } as const;
	const TONE = { met: "text-ok-text", open: "text-fg-muted", blocked: "text-warn-text", skipped: "text-fg-muted" } as const;
	const WORD: Record<CriterionRow["state"], string> = { met: "Met", open: "Open", blocked: "Blocked by the base branch", skipped: "Skipped" };
	const skipped = $derived(container.criteria.skipped.length);
	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

{#snippet item(row: CriterionRow, marks: boolean)}
	<li class="flex items-start gap-2 py-1 text-body max-sm:flex-wrap" data-criterion={row.state}>
		<Icon name={ICON[row.state]} size={18} class="mt-0.5 flex-none {TONE[row.state]}" label={WORD[row.state]} />
		<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", row.state === "skipped" && "text-fg-muted"]}>
			{row.text}
			{#if row.skip}<span class="block text-small text-fg-muted">Skipped{row.skip.by ? ` by ${row.skip.by}` : ""}{row.skip.reason ? `: ${row.skip.reason}` : ""}</span>{/if}
			{#if row.reason}<span class={["block text-small", row.state === "blocked" ? "text-warn-text" : "text-fg-muted"]}>Open: {row.reason}</span>{/if}
			{#if row.tick}<span class="block text-small text-fg-muted">Checked {relativeTime(row.tick.at)}{Object.keys(row.tick.commits).length ? ` on ${commits(row.tick.commits)}` : ""}</span>{/if}
		</span>
		{#if marks}<span class="max-w-[45%] max-sm:max-w-full max-sm:pl-[26px]"><CriterionMarks priority={row.priority} area={row.area} tags={row.tags} ranked={summary.ranked} /></span>{/if}
	</li>
{/snippet}

<PageCard title="Criteria" data={{ "data-project-card": "criteria" }}>
	{#snippet aside()}{criteria.done} of {criteria.total} met{skipped ? ` · ${skipped} skipped` : ""}{/snippet}
	{#if summary.ranked}
		<div class="grid grid-cols-3 gap-2" data-criteria={`${criteria.done}/${criteria.total}`} data-criteria-priorities>
			{#each CRITERION_PRIORITIES as priority (priority)}
				{@const count = summary.priorities[priority]}
				{@const full = count.total > 0 && countLeft(count) === 0}
				<div class={["flex min-w-0 flex-col gap-1.5 rounded-control border px-2.5 py-2", full ? "border-ok bg-ok-bg" : "border-line"]} data-criteria-tile={priority} data-full={full || undefined}>
					<span class="flex"><span class="{BADGE} {PRIORITY_TONE[priority]}">{PRIORITY_LABEL[priority]}</span></span>
					<span class="text-reading font-bold tabular-nums">{count.done} <span class="text-small font-normal text-fg-muted">of {count.total}</span></span>
					<PlanBar done={count.done} total={Math.max(0, count.total - count.skipped)} unit="{PRIORITY_LABEL[priority].toLowerCase()} criteria" size="sm" />
				</div>
			{/each}
		</div>
		{#if verdict}
			<p class={["m-0 flex items-start gap-2 rounded-control px-2.5 py-2 text-small", verdict.tone === "warn" ? "bg-warn-bg text-warn-text" : "bg-ok-bg text-ok-text"]} data-criteria-verdict={verdict.tone}>
				<Icon name={verdict.tone === "warn" ? "alert" : "check-circle"} size={16} class="mt-0.5 flex-none" />
				<span><b class="font-semibold">{verdict.head}</b>{verdict.text ? ` ${verdict.text}` : ""}</span>
			</p>
		{/if}
	{:else}
		<div class="flex flex-col gap-2" data-criteria={`${criteria.done}/${criteria.total}`}>
			<PlanBar done={criteria.done} total={criteria.total} unit="criteria" legend />
		</div>
	{/if}
	{#if check}
		<p class={["m-0 min-w-0 text-small [overflow-wrap:anywhere]", check.ok ? "text-fg-muted" : "text-danger-text"]} data-last-check={check.ok ? "passed" : "failed"}>
			Last check <span class="font-mono">{check.command}</span>, {check.ok ? "passed" : `failed with exit code ${check.exitCode}`}, {relativeTime(check.at)}
		</p>
	{/if}
	{#if areas.length}
		<div class="flex flex-col" data-criteria-areas>
			<h3 class="m-0 text-small font-semibold text-fg">By area</h3>
			{#each areas as area (area.name)}
				<div class="grid grid-cols-[minmax(0,1fr)_90px_52px] items-center gap-2.5 border-t border-line py-1.5 text-body first-of-type:border-t-0" data-criteria-area={area.name ?? ""}>
					<span class="flex min-w-0 flex-wrap items-center gap-x-2">
						<span class="min-w-0 [overflow-wrap:anywhere]">{area.name ?? "Other"}</span>
						{#if area.mustOpen && summary.ranked}<span class="text-small font-medium text-danger-text">{area.mustOpen} must open</span>{/if}
					</span>
					<PlanBar done={area.done} total={Math.max(0, area.total - area.skipped)} unit="criteria" size="sm" />
					<span class="text-right text-small tabular-nums text-fg-muted">{area.done}/{area.total}</span>
				</div>
			{/each}
		</div>
	{/if}
	{#if summary.ranked}
		{#if listed.rows.length}
			<div class="flex flex-col gap-0.5">
				<h3 class="m-0 text-small font-semibold text-fg" data-criteria-listed={listed.label}>{listed.label} <span class="font-normal text-fg-muted">{listed.rows.length}</span></h3>
				<ul class="m-0 flex list-none flex-col gap-0.5 p-0" data-criteria-rows>
					{#each listed.rows as row, i (i)}{@render item(row, true)}{/each}
				</ul>
			</div>
		{/if}
	{:else if rows.length > 0}
		<ul class="m-0 flex list-none flex-col gap-0.5 p-0" data-criteria-rows>
			{#each shown.rows as row, i (i)}{@render item(row, row.tags.length > 0 || !!row.area)}{/each}
		</ul>
	{/if}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-1">
		{#if !summary.ranked && shown.more > 0}
			<button type="button" class={LINK} data-criteria-more onclick={() => (all = true)}>Show {shown.more} more {shown.more === 1 ? "criterion" : "criteria"}</button>
		{:else if !summary.ranked && all && rows.length > criteriaWindow(rows).rows.length}
			<button type="button" class={LINK} onclick={() => (all = false)}>Show fewer criteria</button>
		{/if}
		<button type="button" class={LINK} onclick={onspec}>Open the spec</button>
	</div>
</PageCard>
