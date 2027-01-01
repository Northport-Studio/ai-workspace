<script lang="ts">
	import { onMount } from "svelte";
	import { ChartLegend, ColumnChart, DeltaBadge, EmptyState, Meter, Segmented, Select, SettingsHeading, Skeleton, StatTile, Table, TrendChart, type ChartTone, type TableColumn } from "@yard/shared/ui";
	import Stat from "#lib/admin/Stat.svelte";
	import { admin, type AiUsageGroup, type AiUsageTotals } from "#lib/admin/admin.svelte.ts";
	import InsightCard from "#lib/admin/InsightCard.svelte";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import { beforeName, bucketLabels, cacheHit, compact, n, pct, periodName, rangeText, ratio, usd } from "#lib/admin/insights.ts";

	onMount(() => void admin.loadUsage());
	const GROUPS = [
		{ value: "org", label: "Organization" },
		{ value: "user", label: "Person" },
		{ value: "provider", label: "Agent" },
		{ value: "model", label: "Model" },
		{ value: "day", label: "Day" },
	];
	const NOUN: Record<AiUsageGroup, [string, string]> = { org: ["organization", "organizations"], user: ["person", "people"], provider: ["agent", "agents"], model: ["model", "models"], day: ["day", "days"] };
	const TONES: ChartTone[] = ["darkest", "dark", "mid", "light", "faint"];
	const u = $derived(admin.usage);
	// Remote-run minutes: this calendar month against the one before, from billing, by organization.
	const rm = $derived(u?.runMinutes ?? null);
	const RM_COLUMNS: TableColumn[] = [
		{ key: "name", label: "Organization" },
		{ key: "minutes", label: "Run minutes", width: "260px" },
		{ key: "box", label: "On a box", width: "110px" },
		{ key: "previous", label: "Month before", width: "130px" },
	];
	const rmTop = $derived(Math.max(1, ...(rm?.orgs ?? []).map((o) => o.minutes)));
	const compareView = $derived(admin.usageView === "compare");
	const buckets = $derived(u ? bucketLabels(u.range) : null);
	const before = $derived(beforeName(admin.days, admin.compare));
	const tokens = (t: AiUsageTotals) => t.inputTokens + t.outputTokens;
	const failed = (t: AiUsageTotals) => ratio(t.errors, t.turns);
	const perTurn = (t: AiUsageTotals) => ratio(t.costUsd, t.turns);
	const toneOf = (key: string) => {
		const i = u?.series.keys.findIndex((k) => k.key === key) ?? -1;
		return i >= 0 ? TONES[i] : null;
	};

	const METRIC_NAME = { costUsd: "Cost", turns: "Turns", tokens: "Tokens", cacheHitRate: "Cache hit rate" } as const;
	const metricFormat = $derived(admin.usageMetric === "costUsd" ? usd : admin.usageMetric === "cacheHitRate" ? (v: number) => pct(v) : compact);

	function regroup(v: string) {
		admin.usageGroup = v as AiUsageGroup;
		admin.usage = null;
		admin.usageCompare = null;
		void admin.loadUsage();
	}
	function view(v: string) {
		admin.usageView = v as "overview" | "compare";
		if (v === "compare" && admin.usageGroup === "day") regroup("model");
		else if (v === "compare") void admin.loadCompare();
	}
	const pick = (side: "a" | "b", key: string) => {
		if (side === "a") admin.compareA = key;
		else admin.compareB = key;
		void admin.loadCompare();
	};

	const options = $derived((u?.rows ?? []).filter((r) => r.current.turns > 0).map((r) => ({ value: r.key, label: r.label })));
	const c = $derived(admin.usageCompare);
	const reachName = $derived(admin.usageGroup === "org" ? "People in it" : "Organizations using it");
	const compareRows = $derived(
		c
			? [
					{ label: "Turns", hint: "more is busier", a: c.a.current.turns, b: c.b.current.turns, format: n },
					{ label: "Cost", a: c.a.current.costUsd, b: c.b.current.costUsd, format: usd },
					{ label: "Cost per turn", hint: "lower is cheaper", a: perTurn(c.a.current), b: perTurn(c.b.current), format: usd },
					{ label: "Tokens out per turn", a: ratio(c.a.current.outputTokens, c.a.current.turns), b: ratio(c.b.current.outputTokens, c.b.current.turns), format: n },
					{ label: "Cache hit rate", hint: "higher is cheaper", a: cacheHit(c.a.current), b: cacheHit(c.b.current), format: (v: number) => pct(v) },
					{ label: "Failed turns", hint: "lower is better", a: failed(c.a.current), b: failed(c.b.current), format: (v: number) => pct(v, 1) },
					{ label: reachName, a: c.a.reach, b: c.b.reach, format: n },
				]
			: [],
	);
	/** The two side by side in one sentence. */
	const summary = $derived.by(() => {
		if (!c) return "";
		const parts: string[] = [];
		const [ca, cb] = [perTurn(c.a.current), perTurn(c.b.current)];
		const [fa, fb] = [failed(c.a.current), failed(c.b.current)];
		const fails = Math.abs(fa - fb) < 0.002 ? "fails about as often" : fa < fb ? `fails ${fb - fa < 0.01 ? "a little " : ""}less often` : `fails ${fa - fb < 0.01 ? "a little " : ""}more often`;
		if (ca > 0 && cb > 0) parts.push(ca >= cb ? `${c.a.label} runs ${(ca / cb).toFixed(1)}× the cost per turn of ${c.b.label}, and ${fails}.` : `${c.a.label} runs at ${pct(ca / cb)} of the cost per turn of ${c.b.label}, and ${fails}.`);
		else parts.push(`${c.a.label} ran ${n(c.a.current.turns)} turns to ${n(c.b.current.turns)} of ${c.b.label}, and ${fails}.`);
		const top = Math.min(3, c.a.reach);
		if (c.a.current.turns > 0 && top > 0) parts.push(`${pct(c.a.topShare)} of its turns come from ${top === 1 ? `one ${admin.usageGroup === "org" ? "person" : "organization"}` : `${top} ${admin.usageGroup === "org" ? "people" : "organizations"}`}.`);
		return parts.join(" ");
	});
</script>

<SettingsHeading
	first
	title="AI usage"
	description={compareView
		? "Two of a kind side by side: models, agents, organizations or people, over the same period."
		: "Agent turns as the agents' command-line tools reported them, against the period before. Pick a number to chart it."}
>
	{#snippet aside()}
		<Segmented
			items={[
				{ value: "overview", label: "Overview" },
				{ value: "compare", label: "Compare" },
			]}
			value={admin.usageView}
			onchange={view}
			label="View"
		/>
	{/snippet}
</SettingsHeading>
<PeriodBar days={admin.days} compare={admin.compare} range={u ? rangeText(u.range) : undefined} onchange={(d, cmp) => admin.setPeriod(d, cmp, admin.loadUsage)}>
	<Segmented items={compareView ? GROUPS.filter((g) => g.value !== "day") : GROUPS} value={admin.usageGroup} onchange={regroup} label="Group by" />
</PeriodBar>

{#if !u || !buckets}
	<Skeleton width={240} />
{:else if u.rows.length === 0}
	<EmptyState title="No agent turns in this period">Pick a longer period, or another grouping.</EmptyState>
{:else if compareView}
	{#if options.length < 2}
		<EmptyState title="Only one to compare">Only one {NOUN[admin.usageGroup][0]} ran agents in this period. Pick a longer period, or another grouping.</EmptyState>
	{:else}
		<div class="flex flex-wrap items-center justify-center gap-2" data-admin-compare-pick>
			<span class="inline-block h-0.5 w-5 rounded-full bg-(--text)" aria-hidden="true"></span>
			<Select size="sm" label="First" hideLabel value={admin.compareA} options={options.map((o) => ({ ...o, disabled: o.value === admin.compareB }))} onchange={(v) => pick("a", v)} />
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">against</span>
			<Select size="sm" label="Second" hideLabel value={admin.compareB} options={options.map((o) => ({ ...o, disabled: o.value === admin.compareA }))} onchange={(v) => pick("b", v)} />
			<span class="inline-block h-0.5 w-5 rounded-full bg-accent-text" aria-hidden="true"></span>
		</div>
		{#if !c}
			<Skeleton width={240} />
		{:else}
			<div class="rounded-(--r-3) border border-line bg-(--panel) px-4 py-2" data-admin-compare>
				{#each compareRows as row (row.label)}
					{@const top = Math.max(row.a, row.b) || 1}
					<div class="grid grid-cols-[minmax(0,1fr)_minmax(120px,170px)_minmax(0,1fr)] items-center gap-3 border-t border-line py-2.5 first:border-t-0 max-sm:grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)]">
						<span class="flex min-w-0 items-center justify-end gap-2">
							<span class="flex-none text-(length:--text-md)/(--lh) tabular-nums text-fg">{row.format(row.a)}</span>
							<span class="flex h-2 w-full max-w-[180px] justify-end overflow-hidden rounded-(--r-2) bg-(--hover)" aria-hidden="true"><span class="h-full bg-(--text)" style="width:{(row.a / top) * 100}%"></span></span>
						</span>
						<span class="flex flex-col items-center text-center">
							<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">{row.label}</span>
							{#if row.hint}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{row.hint}</span>{/if}
						</span>
						<span class="flex min-w-0 items-center gap-2">
							<span class="flex h-2 w-full max-w-[180px] overflow-hidden rounded-(--r-2) bg-(--hover)" aria-hidden="true"><span class="h-full bg-accent-text" style="width:{(row.b / top) * 100}%"></span></span>
							<span class="flex-none text-(length:--text-md)/(--lh) tabular-nums text-fg">{row.format(row.b)}</span>
						</span>
					</div>
				{/each}
			</div>
			<InsightCard title={`Turns per ${u.range.bucket}`}>
				{#snippet aside()}
					<ChartLegend
						items={[
							{ label: c.a.label, tone: "darkest", mark: "line" },
							{ label: c.b.label, tone: "accent", mark: "line" },
							{ label: `${c.a.label}, ${before.toLowerCase()}`, tone: "previous", mark: "dashed" },
						]}
					/>
				{/snippet}
				<TrendChart
					label={`Turns per ${u.range.bucket}: ${c.a.label} against ${c.b.label}`}
					labels={buckets.labels}
					axis={buckets.axis}
					format={n}
					area={false}
					series={[
						{ name: `${c.a.label}, ${before.toLowerCase()}`, values: c.a.turns.previous, tone: "previous", dashed: true },
						{ name: c.b.label, values: c.b.turns.current, tone: "accent" },
						{ name: c.a.label, values: c.a.turns.current, tone: "darkest" },
					]}
				/>
			</InsightCard>
			<p class="m-0 rounded-(--r-3) bg-bg-subtle px-4 py-3 text-(length:--text-md)/(--lh) text-fg" data-admin-compare-summary><span class="font-semibold">In short:</span> {summary}</p>
		{/if}
	{/if}
{:else}
	{@const t = u.total}
	<div class="grid grid-cols-4 gap-2 max-md:grid-cols-2" data-admin-usage-tiles>
		<StatTile label="Cost" value={usd(t.current.costUsd)} selected={admin.usageMetric === "costUsd"} onselect={() => (admin.usageMetric = "costUsd")}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={t.current.costUsd} previous={t.previous.costUsd} good="neither" /><span>was {usd(t.previous.costUsd)}</span></span>
		</StatTile>
		<StatTile label="Turns" value={n(t.current.turns)} selected={admin.usageMetric === "turns"} onselect={() => (admin.usageMetric = "turns")}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={t.current.turns} previous={t.previous.turns} /><span>was {n(t.previous.turns)}</span></span>
		</StatTile>
		<StatTile label="Tokens in / out" value="{compact(t.current.inputTokens)} / {compact(t.current.outputTokens)}" selected={admin.usageMetric === "tokens"} onselect={() => (admin.usageMetric = "tokens")}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={tokens(t.current)} previous={tokens(t.previous)} good="neither" /><span>was {compact(t.previous.inputTokens)} / {compact(t.previous.outputTokens)}</span></span>
		</StatTile>
		<StatTile label="Cache hit rate" value={pct(cacheHit(t.current))} selected={admin.usageMetric === "cacheHitRate"} onselect={() => (admin.usageMetric = "cacheHitRate")}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge kind="points" current={cacheHit(t.current)} previous={cacheHit(t.previous)} /><span>was {pct(cacheHit(t.previous))}</span></span>
		</StatTile>
	</div>

	{@const metric = admin.usageMetric}
	<InsightCard title={metric === "cacheHitRate" ? `Cache hit rate per ${u.range.bucket}` : `${METRIC_NAME[metric]} per ${u.range.bucket}, by ${NOUN[admin.usageGroup][0]}`}>
		{#snippet aside()}
			<ChartLegend
				items={metric === "cacheHitRate"
					? [
							{ label: periodName(admin.days), tone: "darkest", mark: "line" },
							{ label: before, tone: "previous", mark: "dashed" },
						]
					: [...u.series.keys.map((k, i) => ({ label: k.label, tone: TONES[i]!, mark: "dot" as const })), { label: before, tone: "previous", mark: "dashed" }]}
			/>
		{/snippet}
		{#if metric === "cacheHitRate"}
			<TrendChart
				label={`Cache hit rate per ${u.range.bucket}, this period against the one before`}
				labels={buckets.labels}
				axis={buckets.axis}
				format={(v) => pct(v)}
				series={[
					{ name: before, values: u.series.all.cacheHitRate.previous, tone: "previous", dashed: true },
					{ name: periodName(admin.days), values: u.series.all.cacheHitRate.current, tone: "darkest" },
				]}
			/>
		{:else}
			<ColumnChart
				label={`${METRIC_NAME[metric]} per ${u.range.bucket}, by ${NOUN[admin.usageGroup][0]}`}
				labels={buckets.labels}
				axis={buckets.axis}
				format={metricFormat}
				series={u.series.keys.map((k, i) => ({ name: k.label, values: u.series[metric][i] ?? [], tone: TONES[i]! }))}
				line={{ name: before, values: u.series.all[metric].previous }}
			/>
		{/if}
	</InsightCard>

	<div class="overflow-x-auto rounded-(--r-3) border border-line" data-admin-usage>
		<table class="w-full border-collapse text-(length:--text-sm)/(--lh)">
			<thead class="bg-(--panel) text-left text-(--text-2)">
				<tr>
					<th class="h-11 px-3 py-2 font-medium">{GROUPS.find((g) => g.value === admin.usageGroup)?.label}</th>
					<th class="h-11 px-3 py-2 text-right font-medium">Turns</th>
					<th class="h-11 px-3 py-2 text-right font-medium">vs before</th>
					<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">Tokens in / out</th>
					<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium" title="Read from the provider's prompt cache, of everything read in">Cache hit</th>
					<th class="h-11 px-3 py-2 text-right font-medium">Failed</th>
					<th class="h-11 whitespace-nowrap px-3 py-2 text-right font-medium">Per turn</th>
					<th class="h-11 px-3 py-2 text-right font-medium">Cost</th>
					<th class="h-11 px-3 py-2 text-right font-medium">vs before</th>
				</tr>
			</thead>
			<tbody>
				{#each u.rows as row (row.key)}
					{@const tone = toneOf(row.key)}
					{@const share = ratio(row.current.costUsd, t.current.costUsd)}
					<tr class="border-t border-line text-fg">
						<td class="h-11 max-w-[260px] px-3 py-2">
							<span class="flex min-w-0 items-center gap-2">
								{#if tone && admin.usageGroup !== "day"}<span class="size-2.5 flex-none rounded-full {{ darkest: 'bg-(--text)', dark: 'bg-(--text-3)', mid: 'bg-(--track)', light: 'bg-(--line-strong)', faint: 'bg-(--sunken)', accent: 'bg-accent-text', previous: 'bg-(--line-strong)' }[tone]}" aria-hidden="true"></span>{/if}
								<span class="flex min-w-0 flex-col">
									<span class="truncate text-fg" class:font-mono={admin.usageGroup === "model"} title={row.label}>{row.label}</span>
									{#if row.detail}<span class="truncate text-(--text-2)">{row.detail}</span>{/if}
								</span>
							</span>
						</td>
						<td class="h-11 px-3 py-2 text-right tabular-nums">{n(row.current.turns)}</td>
						<td class="h-11 px-3 py-2 text-right"><DeltaBadge current={row.current.turns} previous={row.previous.turns} good="neither" /></td>
						<td class="h-11 whitespace-nowrap px-3 py-2 text-right tabular-nums" title="{n(row.current.inputTokens)} in, {n(row.current.outputTokens)} out">{compact(row.current.inputTokens)} / {compact(row.current.outputTokens)}</td>
						<td class="h-11 px-3 py-2 text-right tabular-nums" title="Cache read {n(row.current.cacheReadTokens)} / write {n(row.current.cacheWriteTokens)}">{pct(cacheHit(row.current))}</td>
						<td class="h-11 px-3 py-2 text-right tabular-nums" title="{n(row.current.errors)} failed">{pct(failed(row.current), 1)}</td>
						<td class="h-11 px-3 py-2 text-right tabular-nums">{row.current.turns > row.uncostedTurns ? usd(ratio(row.current.costUsd, row.current.turns - row.uncostedTurns)) : "None"}</td>
						<td class="h-11 px-3 py-2">
							<span class="flex items-center justify-end gap-2 tabular-nums" title="{pct(share)} of the cost">
								<span class="flex h-1.5 w-16 overflow-hidden rounded-(--r-2) bg-(--hover) max-sm:hidden" aria-hidden="true"><span class="h-full bg-(--text)" style="width:{share * 100}%"></span></span>
								{row.current.turns > row.uncostedTurns ? usd(row.current.costUsd) : "None"}
							</span>
						</td>
						<td class="h-11 px-3 py-2 text-right"><DeltaBadge current={row.current.costUsd} previous={row.previous.costUsd} good="neither" /></td>
					</tr>
				{/each}
			</tbody>
			<tfoot>
				<tr class="border-t border-line bg-bg-subtle font-semibold text-fg">
					<td class="h-11 px-3 py-2">All {NOUN[admin.usageGroup][1]}</td>
					<td class="h-11 px-3 py-2 text-right tabular-nums">{n(t.current.turns)}</td>
					<td class="h-11 px-3 py-2 text-right"><DeltaBadge current={t.current.turns} previous={t.previous.turns} good="neither" /></td>
					<td class="h-11 whitespace-nowrap px-3 py-2 text-right tabular-nums">{compact(t.current.inputTokens)} / {compact(t.current.outputTokens)}</td>
					<td class="h-11 px-3 py-2 text-right tabular-nums">{pct(cacheHit(t.current))}</td>
					<td class="h-11 px-3 py-2 text-right tabular-nums">{pct(failed(t.current), 1)}</td>
					<td class="h-11 px-3 py-2 text-right tabular-nums">{usd(perTurn(t.current))}</td>
					<td class="h-11 px-3 py-2 text-right tabular-nums">{usd(t.current.costUsd)}</td>
					<td class="h-11 px-3 py-2 text-right"><DeltaBadge current={t.current.costUsd} previous={t.previous.costUsd} good="neither" /></td>
				</tr>
			</tfoot>
		</table>
	</div>
	{#if u.uncosted.length}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Costs are what the tools report. {u.uncosted.map((x) => `${x.label} reported no cost for ${n(x.turns)} ${x.turns === 1 ? "turn" : "turns"}`).join("; ")}: those count in turns and tokens only.</p>
	{/if}
{/if}

{#if rm}
	<section class="run-minutes" data-admin-run-minutes={rm.period}>
		<div class="rm-head"><h2 class="p-h3">Run minutes</h2><p class="p-c2">Remote runs in {rm.period}, against {rm.previous.period}. Billing counts these, not the period above.</p></div>
		<div class="p-stats">
			<Stat label="Run minutes" icon="cpu" value={n(rm.minutes)} current={rm.minutes} previous={rm.previous.minutes} kind="count" good="neither" note="was {n(rm.previous.minutes)}" />
			<Stat label="On a box" icon="server" value={n(rm.boxMinutes)} current={rm.boxMinutes} previous={rm.previous.boxMinutes} kind="count" good="neither" note="was {n(rm.previous.boxMinutes)}" />
			<Stat label="Organizations" value={String(rm.orgs.length)} note="ran remotely this month" />
		</div>
		{#if rm.orgs.length === 0}
			<EmptyState icon="cpu" title="No remote runs this month">Minutes show here once an organization runs an agent on a remote machine.</EmptyState>
		{:else}
			<div class="p-card admin-table">
				<Table columns={RM_COLUMNS} rows={rm.orgs} label="Run minutes by organization">
					{#snippet cell(o, c)}
						{#if c.key === "name"}{o.name}
						{:else if c.key === "minutes"}<Meter label="Run minutes for {o.name}" value={o.minutes / rmTop} text={n(o.minutes)} />
						{:else if c.key === "box"}{n(o.boxMinutes)}
						{:else}{n(o.previousMinutes)}{/if}
					{/snippet}
				</Table>
				<div class="admin-table-foot"><span>The 10 organizations with the most minutes</span></div>
			</div>
		{/if}
	</section>
{/if}

<style>
	.run-minutes {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		margin-top: var(--s5);
	}
	.rm-head {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.rm-head h2,
	.rm-head p {
		margin: 0;
	}
</style>
