<script lang="ts">
	import type { ItemSummary } from "@yard/shared/contract";
	import { Badge, Button, Icon } from "@yard/shared/ui";
	import { PRIORITY_MARKS, statusMark } from "../format.ts";
	import type { CyclePhase, CycleRow } from "./cycles.svelte.ts";

	/**
	 * The Items app's Cycles and Backlog views (W23), folded in from the plan mod: each cycle with its dates, progress
	 * and items, the running one first; or the Backlog, what is open and in no cycle. Stateless: `CyclesState` in.
	 */
	let {
		view,
		rows,
		backlog,
		loading = false,
		error = null,
		href,
		onimport,
	}: {
		view: "cycles" | "backlog";
		rows: CycleRow[];
		backlog: ItemSummary[];
		loading?: boolean;
		error?: string | null;
		href: (key: string) => string;
		/** Opens the CSV/TSV import (W23). */
		onimport?: () => void;
	} = $props();

	const PHASE_WORDS: Record<CyclePhase, string> = { current: "Current", upcoming: "Upcoming", past: "Past" };
	const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
</script>

{#snippet itemRow(item: ItemSummary)}
	{@const mark = statusMark(item.status)}
	{@const prio = PRIORITY_MARKS[item.priority]}
	<a class="p-row" href={href(item.key)} data-key={item.key}>
		<span class="cell-icon" title={prio.label}>{#if prio.icon}<Icon name={prio.icon} size={14} class={`p-i p-t-${prio.tone}`} />{/if}</span>
		<span class="p-row-meta key">{item.key}</span>
		<Icon name={mark.icon} size={14} class={`p-i p-t-${mark.tone}`} label={mark.label} />
		<span class="p-row-title">{item.title}</span>
	</a>
{/snippet}

<section class="cycles" data-items-view={view} aria-label={view === "cycles" ? "Cycles" : "Backlog"}>
	{#if onimport}
		<div class="bar">
			<span class="p-row-meta">{view === "cycles" ? `${rows.length} ${rows.length === 1 ? "cycle" : "cycles"}` : `${backlog.length} open, in no cycle`}</span>
			<Button size="sm" variant="ghost" icon="upload" onclick={onimport}>Import CSV or TSV</Button>
		</div>
	{/if}
	{#if error}
		<div class="p-empty">
			<div class="p-empty-title">{view === "cycles" ? "Cycles" : "The backlog"} could not be read</div>
			<div class="p-empty-text">{error}</div>
		</div>
	{:else if view === "backlog"}
		{#if backlog.length}
			<div class="p-list lined" role="group">{#each backlog as item (item.id)}{@render itemRow(item)}{/each}</div>
		{:else}
			<div class="p-empty">
				<div class="p-empty-title">{loading ? "Loading…" : "The backlog is empty"}</div>
				{#if !loading}<div class="p-empty-text">Every open item is in a cycle.</div>{/if}
			</div>
		{/if}
	{:else if rows.length}
		{#each rows as row (row.cycle.id)}
			<div class="p-list lined cycle" role="group" aria-label={row.cycle.name} data-phase={row.phase}>
				<div class="p-list-head">
					<Icon name="refresh-cw" size={12} />
					<span class="name">{row.cycle.name}</span>
					<Badge tone={row.phase === "current" ? "accent" : "outline"}>{PHASE_WORDS[row.phase]}</Badge>
					<span class="p-row-meta">{day(row.cycle.startsOn)} – {day(row.cycle.endsOn)}</span>
					<span class="grow"></span>
					<span class="p-row-meta">{row.done} of {row.items.length} done</span>
					<span class="meter" role="meter" aria-label="Done" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(row.progress * 100)}><i style:width={`${Math.round(row.progress * 100)}%`}></i></span>
				</div>
				{#each row.items as item (item.id)}{@render itemRow(item)}{/each}
				{#if !row.items.length}<div class="p-row p-row-tight"><span class="p-row-meta">No items in this cycle yet.</span></div>{/if}
			</div>
		{/each}
	{:else}
		<div class="p-empty">
			<div class="p-empty-title">{loading ? "Loading…" : "No cycles yet"}</div>
			{#if !loading}<div class="p-empty-text">Import a sheet with a cycle, or make one with ⌘K.</div>{/if}
		</div>
	{/if}
</section>

<style>
	.cycles {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 8px 0;
		overflow: auto;
		min-height: 0;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 12px;
	}
	.name {
		font-weight: 600;
		color: var(--text);
	}
	.grow {
		flex: 1;
	}
	.meter {
		display: inline-block;
		width: 64px;
		height: 4px;
		border-radius: var(--r-1);
		background: var(--line);
		overflow: hidden;
	}
	.meter > i {
		display: block;
		height: 100%;
		background: var(--success);
	}
	.p-row {
		color: inherit;
		text-decoration: none;
	}
	.cell-icon {
		display: inline-flex;
		width: 14px;
	}
	.key {
		width: 72px;
	}
</style>
