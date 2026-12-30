<!--
	The automations table (A57): each automation with its kind, what triggers it, its health, when it last ran and
	runs next, and whether it is on; a row's actions run it now and pause or resume it. Stateless: the page passes
	`AutomationsState`'s shown automations.
-->
<script lang="ts">
	import type { AutomationSummary } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { EmptyState, Icon, Skeleton, Table, type TableColumn } from "@yard/shared/ui";
	import { HEALTH_LOOK, timeUntil } from "./health.ts";
	import { KIND_ICON, triggerIcon, triggerText } from "./automations.svelte.ts";

	interface Props {
		automations: readonly AutomationSummary[];
		selected?: string | null;
		loading?: boolean;
		error?: string | null;
		busy?: string | null;
		/** The list is narrowed by the filter or the search. */
		filtered?: boolean;
		now?: number;
		onselect?: (id: string) => void;
		onrun?: (a: AutomationSummary) => void;
		ontoggle?: (a: AutomationSummary, enabled: boolean) => void;
		/** A phone (A66): the name and the actions, with the trigger, health and last run under the name. */
		compact?: boolean;
	}

	let { automations, selected = null, loading = false, error = null, busy = null, filtered = false, now = Date.now(), onselect, onrun, ontoggle, compact = false }: Props = $props();

	const WIDE: TableColumn[] = [
		{ key: "name", label: "Automation" },
		{ key: "trigger", label: "Trigger", width: "180px" },
		{ key: "health", label: "Health", width: "104px" },
		{ key: "last", label: "Last run", width: "104px" },
		{ key: "next", label: "Next", width: "88px" },
		{ key: "actions", label: "", width: "72px", align: "end" },
	];
	const COMPACT: TableColumn[] = [
		{ key: "name", label: "Automation" },
		{ key: "actions", label: "", width: "72px", align: "end" },
	];
	const columns = $derived(compact ? COMPACT : WIDE);


</script>

{#if error}
	<div class="p-alert danger" role="alert"><div class="p-alert-title">The automations could not be read</div><div>{error}</div></div>
{:else if loading && !automations.length}
	<div class="pad">{#each [88, 72, 80] as width (width)}<Skeleton width="{width}%" height="32px" />{/each}</div>
{:else if !automations.length}
	<EmptyState title={filtered ? "No automation matches" : "No automations yet"} icon="workflow">
		{#if filtered}
			Clear the search or pick All to see every automation.
		{:else}
			An automation is a `.flow` in the project's `.yard/automations` folder: steps run on a schedule, on a webhook, on events or from a button.
		{/if}
	</EmptyState>
{:else}
	<div class="p-card">
		<Table {columns} rows={automations as AutomationSummary[]} selected={selected ? [selected] : []} onselect={(id) => onselect?.(id)} class="tall" label="Automations" data-automations-list>
			{#snippet cell(a, column)}
				{#if column.key === "name"}
					<div class="name">
						<span class="p-kind sm k-auto" aria-hidden="true"><Icon name={KIND_ICON[a.kind]} size="sm" /></span>
						<div class="p-cellstack">
							<span class="p-int-name">
								{a.title}
								{#if a.draft}<span class="p-badge outline">Draft</span>{:else if !a.indexed}<span class="p-badge outline" title="Not moved to the new engine yet">Old</span>{/if}
								{#if a.button?.palette}<span class="p-c3" title="Has a button in ⌘K"><Icon name="command" size="sm" /></span>{/if}
							</span>
							{#if compact}
								<span class="p-c3 desc"
									>{triggerText(a)}{#if a.health} · <span class="p-dot-c" style:--c={HEALTH_LOOK[a.health].color} aria-hidden="true"></span> {HEALTH_LOOK[a.health].label}{:else if !a.enabled} · Paused{/if} · {a.lastRunAt ? timeAgo(a.lastRunAt, { now }) : "never run"}</span
								>
							{:else}
								<span class="p-c3 desc">{a.description || a.path}</span>
							{/if}
						</div>
					</div>
				{:else if column.key === "trigger"}
					<span class="p-trig"><Icon name={triggerIcon(a)} size="sm" />{triggerText(a)}</span>
				{:else if column.key === "health"}
					{#if a.health}
						<span class="p-trig"><span class="p-dot-c" style:--c={HEALTH_LOOK[a.health].color} aria-hidden="true"></span>{HEALTH_LOOK[a.health].label}</span>
					{:else}
						<span class="p-c3">{a.enabled ? "—" : "Paused"}</span>
					{/if}
				{:else if column.key === "last"}
					<span class="p-c3">{a.lastRunAt ? timeAgo(a.lastRunAt, { now }) : "never"}</span>
				{:else if column.key === "next"}
					<span class="p-c3">{a.enabled ? timeUntil(a.nextRunAt, now) || "—" : "off"}</span>
				{:else}
					<span class="acts">
						<button type="button" class="p-ib xs" aria-label="Run {a.title} now" title="Run now" disabled={busy === a.id || !a.indexed} onclick={(e) => (e.stopPropagation(), onrun?.(a))} data-automation-run><Icon name="play" size="sm" /></button>
						<button type="button" class="p-ib xs" aria-label="{a.enabled ? 'Pause' : 'Resume'} {a.title}" title={a.enabled ? "Pause" : "Resume"} disabled={busy === a.id || !a.indexed} onclick={(e) => (e.stopPropagation(), ontoggle?.(a, !a.enabled))} data-automation-toggle><Icon name={a.enabled ? "circle-pause" : "circle-play"} size="sm" /></button>
					</span>
				{/if}
			{/snippet}
		</Table>
	</div>
{/if}

<style>
	.pad {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.desc {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.acts {
		display: inline-flex;
		gap: 2px;
	}
</style>
