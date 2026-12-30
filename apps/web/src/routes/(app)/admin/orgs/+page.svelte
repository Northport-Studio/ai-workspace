<script lang="ts">
	import { onMount } from "svelte";
	import { DeltaBadge, EmptyState, Inspector, KeyValue, Segmented, Skeleton, Sparkline, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import { admin, type AdminOrgActivity } from "#lib/admin/admin.svelte.ts";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import Stat from "#lib/admin/Stat.svelte";
	import { n, rangeText, usd } from "#lib/admin/insights.ts";
	import { listOrgs, showingText } from "#lib/admin/tables.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadOrgs());
	const SORTS = [
		{ value: "active", label: "Most active" },
		{ value: "growing", label: "Growing" },
		{ value: "dropping", label: "Dropping" },
		{ value: "newest", label: "Newest" },
	];
	const COLUMNS: TableColumn[] = [
		{ key: "name", label: "Organization" },
		{ key: "people", label: "Active people", align: "end", width: "120px" },
		{ key: "daily", label: "Last 14 days", width: "100px" },
		{ key: "turns", label: "Turns", align: "end", width: "80px" },
		{ key: "delta", label: "vs before", align: "end", width: "90px" },
		{ key: "cost", label: "AI cost", align: "end", width: "90px" },
		{ key: "last", label: "Last active", align: "end", width: "110px" },
	];
	const FIRST = 25;
	const r = $derived(admin.orgs);
	const isNew = (o: AdminOrgActivity) => !!r && o.createdAt >= r.range.from;
	const listed = $derived(r ? listOrgs(r.orgs, admin.orgQuery, admin.orgSort) : []);
	const shown = $derived(admin.orgsAll ? listed : listed.slice(0, FIRST));

	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows
	const selected = $derived(listed.find((o) => o.id === selectedId) ?? null);
</script>

<p class="p-c2 admin-lede">Names, counts and how much each uses. Admins of this instance do not get into organizations' workspaces.</p>
<PeriodBar days={admin.days} compare={admin.compare} range={r ? rangeText(r.range) : undefined} onchange={(d, c) => admin.setPeriod(d, c, admin.loadOrgs)} />
{#if !r}
	<Skeleton width={240} />
{:else if r.orgs.length === 0}
	<EmptyState size="page" icon="building-2" title="No organizations yet">They appear here when people set one up.</EmptyState>
{:else}
	<div class="p-stats two" data-admin-orgs-summary>
		<Stat label="Organizations" icon="building-2" value={n(r.orgs.length)} kind="count" current={r.newOrgs.current} previous={0} note="new · was {n(r.newOrgs.previous)} new before" />
		<Stat label="Active this period" icon="bot" value={n(r.activeOrgs.current)} kind="count" current={r.activeOrgs.current} previous={r.activeOrgs.previous} note="ran an agent · was {n(r.activeOrgs.previous)}" />
	</div>

	<div class="admin-filters">
		<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by name or slug" value={admin.orgQuery} oninput={(v: string) => (admin.orgQuery = v)} /></div>
		<Segmented size="sm" items={SORTS} value={admin.orgSort} onchange={(v) => (admin.orgSort = v as typeof admin.orgSort)} label="Sort" />
	</div>
	{#if listed.length === 0}
		<EmptyState size="page" icon="search" title="Nobody matches">Try part of a name or slug.</EmptyState>
	{:else}
		<div class={["admin-split", { open: !!selected }]}>
			<div class="p-card admin-table" data-admin-orgs>
				<Table columns={COLUMNS} rows={shown} label="Organizations" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
					{#snippet cell(o, c)}
						{#if c.key === "name"}
							<span class="admin-cell" data-admin-org={o.slug}>
								<span title={o.name}>{o.name}</span>
								<span>/{o.slug} · {o.workspaces} {o.workspaces === 1 ? "workspace" : "workspaces"}</span>
							</span>
						{:else if c.key === "people"}
							{o.activePeople} of {o.members}
						{:else if c.key === "daily"}
							<Sparkline points={o.daily} label="Agent turns per day, last 14 days" format={n} width={80} height={24} />
						{:else if c.key === "turns"}
							{n(o.turns)}
						{:else if c.key === "delta"}
							{#if isNew(o) && o.previousTurns === 0}<span class="p-badge accent">New</span>{:else}<DeltaBadge current={o.turns} previous={o.previousTurns} />{/if}
						{:else if c.key === "cost"}
							{usd(o.costUsd)}
						{:else}
							<span class="p-c2">{o.lastActiveAt ? relativeTime(o.lastActiveAt) : "Never"}</span>
						{/if}
					{/snippet}
				</Table>
				<div class="admin-table-foot">
					<span>{showingText(shown.length, listed.length, ["organization", "organizations"])}</span>
					{#if listed.length > FIRST}
						<button type="button" class="p-btn sm ghost" onclick={() => (admin.orgsAll = !admin.orgsAll)}>{admin.orgsAll ? "Show fewer" : "Show all"}</button>
					{/if}
				</div>
			</div>
			{#if selected}
				<AdminDetail title={selected.name} onclose={() => (selectedId = null)} data-admin-org-detail={selected.slug}>
					<Inspector sections={[{ id: "org", title: "Organization" }, { id: "use", title: "This period" }]}>
						{#snippet section(id)}
							{#if id === "org"}
								<KeyValue
									rows={[
										{ key: "Slug", value: `/${selected.slug}`, mono: true },
										{ key: "Created", value: relativeTime(selected.createdAt) },
										{ key: "Members", value: n(selected.members) },
										{ key: "Workspaces", value: n(selected.workspaces) },
										{ key: "Computers", value: n(selected.runners) },
									]}
								/>
							{:else}
								<KeyValue
									rows={[
										{ key: "Active people", value: `${selected.activePeople} of ${selected.members}` },
										{ key: "Agent turns", value: `${n(selected.turns)}, was ${n(selected.previousTurns)}` },
										{ key: "AI cost", value: usd(selected.costUsd) },
										{ key: "Last active", value: selected.lastActiveAt ? relativeTime(selected.lastActiveAt) : "Never" },
									]}
								/>
							{/if}
						{/snippet}
					</Inspector>
				</AdminDetail>
			{/if}
		</div>
	{/if}
{/if}

<style>
	.two {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	@media (max-width: 600px) {
		.two {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
