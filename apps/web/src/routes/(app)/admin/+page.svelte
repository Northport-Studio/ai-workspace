<script lang="ts">
	import { onMount } from "svelte";
	import { ChartLegend, DeltaBadge, Icon, Segmented, SettingsHeading, Skeleton, Sparkline, StatTile, TrendChart } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import InsightCard from "#lib/admin/InsightCard.svelte";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import { beforeName, bucketLabels, n, periodName, pct, rangeText, ratio, usd } from "#lib/admin/insights.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadOverview());
	const o = $derived(admin.overview);
	const buckets = $derived(o ? bucketLabels(o.range) : null);
	const failedRate = $derived(o ? { current: o.series.failedTurns.current.map((f, i) => ratio(f, o.series.turns.current[i] ?? 0)), previous: o.series.failedTurns.previous.map((f, i) => ratio(f, o.series.turns.previous[i] ?? 0)) } : null);
	const METRICS = [
		{ value: "turns", label: "Turns" },
		{ value: "people", label: "People" },
		{ value: "costUsd", label: "Cost" },
	];
	const metricName = $derived(admin.overviewMetric === "turns" ? "Agent turns" : admin.overviewMetric === "people" ? "People who ran an agent" : "AI cost");
	const format = $derived(admin.overviewMetric === "costUsd" ? usd : n);
	/** The widest bar of Biggest changes: the most turns in either period. */
	const widest = $derived(Math.max(1, ...(o?.changes.flatMap((c) => [c.turns, c.previousTurns]) ?? [])));

	const needs = $derived.by(() => {
		if (!o) return [];
		const { runners, waiting, feedback, failedEmails } = o.needs;
		const offline = runners.offline.slice(0, 3).map((r) => `${r.name}${r.lastSeenAt ? ` since ${relativeTime(r.lastSeenAt)}` : ""}`);
		return [
			{
				href: "/admin/runners",
				label: "Computers offline",
				value: `${runners.offline.length} of ${runners.total}`,
				reason: [runners.offline.length ? offline.join(", ") + (runners.offline.length > 3 ? ", …" : "") : runners.total ? "All online" : "No computers yet", runners.pendingDevices ? `${runners.pendingDevices} waiting for a machine decision` : "", runners.pendingPromotions ? `${runners.pendingPromotions} to make official` : ""].filter(Boolean).join(" · "),
				tone: runners.offline.length || runners.pendingDevices || runners.pendingPromotions ? "bg-warn" : "bg-(--track)",
			},
			{ href: "/admin/users", label: "People waiting for early access", value: n(waiting.count), reason: waiting.oldestAt ? `Oldest asked ${relativeTime(waiting.oldestAt)}` : "Nobody waiting", tone: waiting.count ? "bg-warn" : "bg-(--track)" },
			{ href: "/admin/feedback", label: "New feedback", value: n(feedback.open), reason: feedback.lastDay ? `${feedback.lastDay} since yesterday` : "None since yesterday", tone: "bg-(--track)" },
			{ href: "/admin/email", label: "Failed emails", value: n(failedEmails.lastDay), reason: `Last 24 hours${failedEmails.error ? ` · ${failedEmails.error}` : ""}`, tone: failedEmails.lastDay ? "bg-danger" : "bg-(--track)" },
		];
	});
</script>

<SettingsHeading first title="Overview" description="Across every organization on this instance, against the period before." />
<PeriodBar days={admin.days} compare={admin.compare} range={o ? rangeText(o.range) : undefined} onchange={(d, c) => admin.setPeriod(d, c, admin.loadOverview)} />
{#if !o || !buckets || !failedRate}
	<Skeleton width={240} />
{:else}
	<div class="grid grid-cols-3 gap-2 max-md:grid-cols-2 max-sm:grid-cols-1" data-admin-overview>
		<StatTile label="Active people" value={n(o.activePeople.current)}>
			{#snippet trend()}<Sparkline points={o.series.people.current} previous={o.series.people.previous} label="People who ran an agent, per day" format={n} />{/snippet}
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={o.activePeople.current} previous={o.activePeople.previous} /><span>of {n(o.people)} · was {n(o.activePeople.previous)}</span></span>
		</StatTile>
		<StatTile label="Agent turns" value={n(o.turns.current)}>
			{#snippet trend()}<Sparkline points={o.series.turns.current} previous={o.series.turns.previous} label="Agent turns per day" format={n} />{/snippet}
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={o.turns.current} previous={o.turns.previous} /><span>was {n(o.turns.previous)}</span></span>
		</StatTile>
		<StatTile label="AI cost" value={usd(o.costUsd.current)}>
			{#snippet trend()}<Sparkline points={o.series.costUsd.current} previous={o.series.costUsd.previous} label="AI cost per day" format={usd} />{/snippet}
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={o.costUsd.current} previous={o.costUsd.previous} good="neither" /><span>was {usd(o.costUsd.previous)}</span></span>
		</StatTile>
		<StatTile label="Cost per turn" value={usd(ratio(o.costUsd.current, o.turns.current))}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={ratio(o.costUsd.current, o.turns.current)} previous={ratio(o.costUsd.previous, o.turns.previous)} good="down" /><span>was {usd(ratio(o.costUsd.previous, o.turns.previous))}</span></span>
		</StatTile>
		<StatTile label="Failed turns" value={pct(ratio(o.failedTurns.current, o.turns.current), 1)}>
			{#snippet trend()}<Sparkline points={failedRate.current} previous={failedRate.previous} label="Share of turns that failed, per day" format={(v) => pct(v, 1)} />{/snippet}
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge kind="points" current={ratio(o.failedTurns.current, o.turns.current)} previous={ratio(o.failedTurns.previous, o.turns.previous)} good="down" /><span>was {pct(ratio(o.failedTurns.previous, o.turns.previous), 1)}</span></span>
		</StatTile>
		<StatTile label="New organizations" value={n(o.newOrgs.current)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge kind="count" current={o.newOrgs.current} previous={o.newOrgs.previous} /><span>was {n(o.newOrgs.previous)} · {n(o.orgs)} in all</span></span>
		</StatTile>
	</div>

	<InsightCard title={`${metricName} per ${o.range.bucket}`}>
		{#snippet aside()}
			<ChartLegend items={[{ label: periodName(admin.days), tone: "darkest", mark: "line" }, { label: beforeName(admin.days, admin.compare), tone: "previous", mark: "dashed" }]} />
			<Segmented items={METRICS} value={admin.overviewMetric} onchange={(v) => (admin.overviewMetric = v as typeof admin.overviewMetric)} label="Metric" />
		{/snippet}
		<TrendChart
			label={`${metricName} per ${o.range.bucket}, this period against the one before`}
			labels={buckets.labels}
			axis={buckets.axis}
			{format}
			series={[
				{ name: beforeName(admin.days, admin.compare), values: o.series[admin.overviewMetric].previous, tone: "previous", dashed: true },
				{ name: periodName(admin.days), values: o.series[admin.overviewMetric].current, tone: "darkest" },
			]}
		/>
	</InsightCard>

	<div class="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-3 max-md:grid-cols-1">
		<InsightCard title="Biggest changes">
			{#snippet aside()}<a href="/admin/orgs" class="text-(length:--text-sm)/(--lh) text-accent-text no-underline hover:underline">All organizations</a>{/snippet}
			<p class="m-0 -mt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Agent turns per organization. The thin bar is the period before.</p>
			{#if o.changes.length === 0}
				<p class="m-0 pb-1 text-(length:--text-sm)/(--lh) text-(--text-2)">No agent turns in either period.</p>
			{:else}
				<ul class="m-0 list-none p-0" data-admin-changes>
					{#each o.changes as c (c.id)}
						<li class="grid grid-cols-[minmax(0,1fr)_120px_auto] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_56px_auto] border-t border-line py-2 first:border-t-0">
							<span class="min-w-0 truncate text-(length:--text-md)/(--lh) text-fg" title={c.name}>{c.name}</span>
							<span class="flex flex-col gap-1" aria-hidden="true">
								<span class="flex h-2 w-full overflow-hidden rounded-(--r-2) bg-(--hover)"><span class="h-full bg-(--text)" style="width:{(c.turns / widest) * 100}%"></span></span>
								<span class="flex h-1.5 w-full overflow-hidden rounded-(--r-2)"><span class="h-full bg-(--line-strong)" style="width:{(c.previousTurns / widest) * 100}%"></span></span>
							</span>
							<span class="flex w-[132px] items-center justify-end max-sm:w-auto gap-2 text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)">{n(c.turns)} <DeltaBadge current={c.turns} previous={c.previousTurns} /></span>
						</li>
					{/each}
				</ul>
			{/if}
		</InsightCard>
		<InsightCard title="Needs a look" flush>
			<ul class="-mx-4 m-0 list-none p-0" data-admin-needs>
				{#each needs as row (row.href)}
					<li class="border-t border-line">
						<a href={row.href} class="flex min-h-11 items-center gap-3 px-4 py-2 text-fg no-underline transition-colors duration-150 hover:bg-(--hover)">
							<span class="size-2 flex-none rounded-full {row.tone}" aria-hidden="true"></span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-(length:--text-md)/(--lh)">{row.label}</span>
								<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={row.reason}>{row.reason}</span>
							</span>
							<span class="text-(length:--text-md)/(--lh) font-medium tabular-nums">{row.value}</span>
							<Icon name="chevron-right" size={16} class="text-(--text-2)" />
						</a>
					</li>
				{/each}
			</ul>
		</InsightCard>
	</div>
{/if}
