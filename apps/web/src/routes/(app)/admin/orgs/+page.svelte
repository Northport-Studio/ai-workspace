<script lang="ts">
	import { onMount } from "svelte";
	import { DeltaBadge, EmptyState, Segmented, SettingsHeading, Skeleton, Sparkline, StackedBar, StatTile, TextField, type StackedTone } from "@yard/shared/ui";
	import { admin, type AdminOrgActivity } from "#lib/admin/admin.svelte.ts";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import { n, rangeText, usd } from "#lib/admin/insights.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadOrgs());
	const SORTS = [
		{ value: "active", label: "Most active" },
		{ value: "growing", label: "Growing" },
		{ value: "dropping", label: "Dropping" },
		{ value: "newest", label: "Newest" },
	];
	const FIRST = 25;
	const TONES: StackedTone[] = ["darkest", "dark", "mid", "muted"];
	const r = $derived(admin.orgs);
	const isNew = (o: AdminOrgActivity) => !!r && o.createdAt >= r.range.from;
	const listed = $derived.by(() => {
		if (!r) return [];
		const q = admin.orgQuery.trim().toLowerCase();
		const rows = r.orgs.filter((o) => !q || o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q));
		const delta = (o: AdminOrgActivity) => o.turns - o.previousTurns;
		const by = {
			active: (a: AdminOrgActivity, b: AdminOrgActivity) => b.turns - a.turns || b.costUsd - a.costUsd,
			growing: (a: AdminOrgActivity, b: AdminOrgActivity) => delta(b) - delta(a),
			dropping: (a: AdminOrgActivity, b: AdminOrgActivity) => delta(a) - delta(b),
			newest: (a: AdminOrgActivity, b: AdminOrgActivity) => b.createdAt.localeCompare(a.createdAt),
		}[admin.orgSort];
		return [...rows].sort((a, b) => by(a, b) || a.name.localeCompare(b.name));
	});
	const shown = $derived(admin.orgsAll ? listed : listed.slice(0, FIRST));
</script>

<SettingsHeading first title="Organizations" description="Names, counts and how much each uses. Admins of this instance do not get into organizations' workspaces." />
<PeriodBar days={admin.days} compare={admin.compare} range={r ? rangeText(r.range) : undefined} onchange={(d, c) => admin.setPeriod(d, c, admin.loadOrgs)} />
{#if !r}
	<Skeleton width={240} />
{:else if r.orgs.length === 0}
	<EmptyState title="No organizations yet">They appear here when people set one up.</EmptyState>
{:else}
	<div class="grid grid-cols-3 gap-2 max-md:grid-cols-1" data-admin-orgs-summary>
		<StatTile label="Organizations" value={n(r.orgs.length)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-small text-fg-muted"><DeltaBadge kind="count" current={r.newOrgs.current} previous={0} /><span>new · was {n(r.newOrgs.previous)} new before</span></span>
		</StatTile>
		<StatTile label="Active this period" value={n(r.activeOrgs.current)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-small text-fg-muted"><DeltaBadge kind="count" current={r.activeOrgs.current} previous={r.activeOrgs.previous} /><span>ran an agent · was {n(r.activeOrgs.previous)}</span></span>
		</StatTile>
		<StatTile label="By plan" value="">
			<StackedBar label="Organizations by plan" segments={r.plans.map((p, i) => ({ id: p.id, label: p.name, value: p.orgs, text: `${p.orgs}${p.newOrgs ? ` · +${p.newOrgs}` : ""}`, tone: TONES[Math.min(i, TONES.length - 1)]! }))} />
		</StatTile>
	</div>

	<div class="flex flex-wrap items-end gap-[10px]">
		<Segmented items={SORTS} value={admin.orgSort} onchange={(v) => (admin.orgSort = v as typeof admin.orgSort)} label="Sort" />
		<div class="min-w-[200px] flex-1"><TextField size="sm" label="Search" placeholder="Search by name or slug" value={admin.orgQuery} oninput={(v: string) => (admin.orgQuery = v)} /></div>
	</div>
	{#if listed.length === 0}
		<EmptyState title="Nobody matches">Try part of a name or slug.</EmptyState>
	{:else}
		<div class="overflow-x-auto rounded-panel border border-line" data-admin-orgs>
			<table class="w-full border-collapse text-small">
				<thead class="bg-surface text-left text-fg-muted">
					<tr>
						<th class="h-11 px-3 py-2 font-medium">Organization</th>
						<th class="h-11 px-3 py-2 font-medium">Plan</th>
						<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">Active people</th>
						<th class="h-11 whitespace-nowrap px-3 py-2 font-medium">Last 14 days</th>
						<th class="h-11 px-3 py-2 text-right font-medium">Turns</th>
						<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">vs before</th>
						<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">AI cost</th>
						<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">Last active</th>
					</tr>
				</thead>
				<tbody>
					{#each shown as o (o.id)}
						<tr class="border-t border-line text-fg" data-admin-org={o.slug}>
							<td class="h-11 max-w-[240px] px-3 py-2">
								<span class="flex min-w-0 flex-col">
									<span class="truncate text-body text-fg" title={o.name}>{o.name}</span>
									<span class="truncate text-fg-muted" title="created {relativeTime(o.createdAt)}">/{o.slug} · {o.workspaces} {o.workspaces === 1 ? "workspace" : "workspaces"} · {o.runners} {o.runners === 1 ? "runner" : "runners"}</span>
								</span>
							</td>
							<td class="h-11 whitespace-nowrap px-3 py-2 text-fg-muted">{o.plan.name}{o.plan.version ? ` v${o.plan.version}` : ""}{o.grandfathered ? " (earlier terms)" : ""}</td>
							<td class="h-11 px-3 py-2">
								<span class="flex items-center justify-end gap-2 whitespace-nowrap tabular-nums">
									<span class="flex h-1.5 w-14 overflow-hidden rounded-control bg-surface-hover max-sm:hidden" aria-hidden="true"><span class="h-full bg-gray-12" style="width:{o.members ? (Math.min(o.activePeople, o.members) / o.members) * 100 : 0}%"></span></span>
									{o.activePeople} of {o.members}
								</span>
							</td>
							<td class="h-11 px-3 py-2"><Sparkline points={o.daily} label="Agent turns per day, last 14 days" format={n} width={80} height={24} /></td>
							<td class="h-11 px-3 py-2 text-right tabular-nums">{n(o.turns)}</td>
							<td class="h-11 px-3 py-2 text-right">
								{#if isNew(o) && o.previousTurns === 0}<span class="inline-flex rounded-control bg-info-bg px-1.5 font-medium text-info-text">New</span>{:else}<DeltaBadge current={o.turns} previous={o.previousTurns} />{/if}
							</td>
							<td class="h-11 px-3 py-2 text-right tabular-nums">{usd(o.costUsd)}</td>
							<td class="h-11 whitespace-nowrap px-3 py-2 text-right text-fg-muted">{o.lastActiveAt ? relativeTime(o.lastActiveAt) : "Never"}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if listed.length > FIRST}
			<p class="m-0 text-small text-fg-muted">
				{#if admin.orgsAll}
					All {listed.length} organizations · <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-small text-accent-text hover:underline" onclick={() => (admin.orgsAll = false)}>Show fewer</button>
				{:else}
					{listed.length - FIRST} more organizations · <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-small text-accent-text hover:underline" onclick={() => (admin.orgsAll = true)}>Show all</button>
				{/if}
			</p>
		{/if}
	{/if}
{/if}
