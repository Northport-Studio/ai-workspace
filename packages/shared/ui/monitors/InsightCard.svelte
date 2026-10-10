<script lang="ts">
	import type { Snippet } from "svelte";
	import type { InsightMapping, InsightResult, InsightViz } from "../../src/contract/monitors.ts";
	import Sparkline from "../settings/Sparkline.svelte";
	import BarChart from "./BarChart.svelte";
	import LineChart from "./LineChart.svelte";

	interface Props {
		title: string;
		/** The question it answers, as it was asked. */
		question?: string;
		viz: InsightViz;
		mapping: InsightMapping;
		/** The last answer; null before it ran. */
		result: InsightResult | null;
		/** Why the last refresh failed. */
		error?: string | null;
		/** A `stat` card's earlier values, oldest first. */
		trend?: number[];
		/** "6 min ago". */
		when?: string;
		/** The query, under a disclosure. */
		sql?: string;
		/** A quiet tag beside the title ("New answer"). */
		tag?: string;
		/** Buttons under the card. */
		actions?: Snippet;
		/** Fewer rows and a smaller chart (a canvas block). */
		compact?: boolean;
	}

	let { title, question, viz, mapping, result, error, trend = [], when, sql, tag, actions, compact = false }: Props = $props();

	const rows = $derived(result?.rows ?? []);
	const columns = $derived(result?.columns ?? []);
	const xKey = $derived(mapping.x ?? columns[0]);
	const yKeys = $derived(mapping.y?.length ? mapping.y : columns.filter((c) => c !== xKey).slice(0, 1));
	const num = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : null);
	const cell = (v: unknown): string => (v === null || v === undefined ? "None" : typeof v === "object" ? JSON.stringify(v) : typeof v === "number" ? v.toLocaleString() : String(v));
	const stat = $derived.by(() => {
		const row = rows[0];
		if (!row) return null;
		const key = mapping.value ?? yKeys[0] ?? columns[0];
		return key ? row[key] : null;
	});
	const statLabel = $derived(mapping.label && rows[0] ? cell(rows[0][mapping.label]) : null);
	const labels = $derived(rows.map((r) => cell(xKey ? r[xKey] : "")));
	const shownRows = $derived(rows.slice(0, compact ? 5 : 50));
</script>

<article class="flex min-w-0 flex-col gap-3" data-insight-card={viz}>
	<header class="flex min-w-0 items-start gap-2">
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<h3 class="m-0 truncate text-body font-semibold text-fg">{title}</h3>
			{#if question && question !== title}<p class="m-0 line-clamp-2 text-small text-fg-muted">{question}</p>{/if}
		</div>
		{#if tag}<span class="flex-none rounded-control bg-info-bg px-2 py-0.5 text-small text-info-text">{tag}</span>{/if}
	</header>

	{#if error}
		<p class="m-0 break-words text-small text-danger-text" role="alert">The last refresh failed: {error}</p>
	{/if}
	{#if !result}
		<p class="m-0 text-small text-fg-muted">{error ? "No answer to show yet." : "Not run yet."}</p>
	{:else if viz === "stat"}
		<div class="flex flex-wrap items-end gap-3">
			<span class="text-h1 font-semibold text-fg" data-insight-value>{cell(stat)}</span>
			{#if statLabel}<span class="pb-1.5 text-small text-fg-muted">{statLabel}</span>{/if}
			{#if trend.length > 1}<span class="pb-1"><Sparkline points={trend} label="{title}, earlier values" width={compact ? 96 : 140} /></span>{/if}
		</div>
	{:else if viz === "line" && rows.length}
		<LineChart {labels} series={yKeys.map((k) => ({ name: k, values: rows.map((r) => num(r[k])) }))} label={title} height={compact ? 110 : 160} />
	{:else if viz === "bar" && rows.length}
		<BarChart {labels} values={rows.map((r) => num(r[yKeys[0] ?? ""]))} label={title} height={compact ? 110 : 160} />
	{:else if rows.length}
		<div class="min-w-0 overflow-x-auto">
			<table class="w-full border-collapse text-small">
				<thead>
					<tr>{#each columns as c (c)}<th class="border-b border-line px-1 py-1.5 text-left font-medium text-fg-muted" scope="col">{c}</th>{/each}</tr>
				</thead>
				<tbody>
					{#each shownRows as row, i (i)}
						<tr>{#each columns as c (c)}<td class="border-b border-line px-1 py-1.5 text-fg">{cell(row[c])}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
			{#if rows.length > shownRows.length || result.truncated}<p class="m-0 pt-1.5 text-small text-fg-muted">{rows.length > shownRows.length ? `${rows.length - shownRows.length} more rows` : "More rows than were kept"}</p>{/if}
		</div>
	{:else}
		<p class="m-0 text-small text-fg-muted">The query answered no rows.</p>
	{/if}

	{#if sql || when}
		<footer class="flex min-w-0 flex-col gap-2">
			{#if sql}
				<details class="min-w-0">
					<summary class="flex min-h-6 cursor-pointer items-center text-small text-fg-muted">Query, checked as one read-only SELECT</summary>
					<pre class="m-0 mt-1.5 overflow-x-auto rounded-control border border-line bg-bg-subtle p-2.5 font-mono text-small text-fg">{sql}</pre>
				</details>
			{/if}
			{#if when}<span class="text-small text-fg-muted">Answered {when}{result ? `, ${result.durationMs} ms` : ""}</span>{/if}
		</footer>
	{/if}
	{#if actions}<div class="flex flex-wrap gap-2">{@render actions()}</div>{/if}
</article>
