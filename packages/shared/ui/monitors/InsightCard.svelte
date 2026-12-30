<script lang="ts">
	import type { Snippet } from "svelte";
	import type { InsightMapping, InsightResult, InsightViz } from "../../src/contract/monitors.ts";
	import Icon from "../Icon.svelte";
	import Sparkline from "../settings/Sparkline.svelte";
	import Tag from "../Tag.svelte";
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
		/** Columns set to "Only people": a table's header marks them with a lock, and its foot says what the lock means. */
		locked?: string[];
		/** The sentence under a table that says what the lock means. Off when whoever draws the card says it in a line of its own. */
		lockNote?: boolean;
		/** A kind label before the title ("Stat"). */
		kind?: string;
		/** A control at the end of the header (a "more" button). */
		aside?: Snippet;
	}

	let { title, question, viz, mapping, result, error, trend = [], when, sql, tag, actions, compact = false, locked = [], lockNote = true, kind, aside }: Props = $props();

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
	/** Bars as rows, longest value first to last in the query's order: steps one after another (a funnel), or names too long for an axis. */
	const bars = $derived.by(() => {
		const values = rows.map((r) => num(r[yKeys[0] ?? ""]));
		const top = Math.max(...values.map((v) => v ?? 0), 0) || 1;
		return rows.slice(0, compact ? 6 : 30).map((_, i) => ({ label: labels[i] ?? "", value: values[i] ?? null, share: Math.max(0, Math.min(100, (((values[i] ?? 0) as number) / top) * 100)) }));
	});
	const barDigits = $derived(Math.max(2, ...bars.map((b) => (b.value === null ? 4 : b.value.toLocaleString().length))));
	const anyLocked = $derived(lockNote && columns.some((c) => locked.includes(c)));
</script>

<article class="flex min-w-0 flex-col gap-3" data-insight-card={viz}>
	<header class="flex min-w-0 items-start gap-2">
		{#if kind}<Tag>{kind}</Tag>{/if}
		<div class={["flex min-w-0 flex-1 flex-col gap-0.5", kind && "min-h-6 justify-center"]}>
			<h3 class="m-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg">{title}</h3>
			{#if question && question !== title}<p class="m-0 line-clamp-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{question}</p>{/if}
		</div>
		{#if tag}<span class="flex-none rounded-(--r-2) bg-info-bg px-2 py-0.5 text-(length:--text-sm)/(--lh) text-info-text">{tag}</span>{/if}
		{#if aside}<span class="-my-0.5 -mr-1 flex flex-none items-center">{@render aside()}</span>{/if}
	</header>

	{#if error}
		<p class="m-0 break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert">The last refresh failed: {error}</p>
	{/if}
	{#if !result}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{error ? "No answer to show yet." : "Not run yet."}</p>
	{:else if viz === "stat"}
		<div class="flex flex-wrap items-end gap-3">
			<span class="text-h1 font-semibold text-fg" data-insight-value>{cell(stat)}</span>
			{#if statLabel}<span class="pb-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{statLabel}</span>{/if}
			{#if trend.length > 1}<span class="pb-1"><Sparkline points={trend} label="{title}, earlier values" width={compact ? 96 : 140} /></span>{/if}
		</div>
	{:else if viz === "line" && rows.length}
		<LineChart {labels} series={yKeys.map((k) => ({ name: k, values: rows.map((r) => num(r[k])) }))} label={title} height={compact ? 110 : 160} />
	{:else if viz === "bar" && rows.length && mapping.horizontal}
		<ol class="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0" aria-label={title} data-insight-bars="horizontal">
			{#each bars as bar, i (i)}
				<li class="grid min-w-0 items-center gap-3 text-(length:--text-sm)/(--lh)" style="grid-template-columns:minmax(0,2fr) minmax(0,3fr) {barDigits}ch">
					<span class="truncate text-fg" title={bar.label}>{bar.label}</span>
					<span class="h-4 overflow-hidden rounded-(--r-2) bg-(--hover)"><span class="block h-full rounded-(--r-2) bg-(--track)" style="width:{bar.share}%"></span></span>
					<span class="text-right tabular-nums text-fg">{bar.value === null ? "None" : bar.value.toLocaleString()}</span>
				</li>
			{/each}
		</ol>
		{#if rows.length > bars.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{rows.length - bars.length} more rows</p>{/if}
	{:else if viz === "bar" && rows.length}
		<BarChart {labels} values={rows.map((r) => num(r[yKeys[0] ?? ""]))} label={title} height={compact ? 110 : 160} />
	{:else if rows.length}
		<div class={["min-w-0 overflow-x-auto", !compact && "rounded-(--r-2) border border-line"]}>
			<table class="w-full border-collapse text-(length:--text-sm)/(--lh)">
				<thead class={[!compact && "bg-(--panel)"]}>
					<tr>
						{#each columns as c (c)}
							<th class={["text-left", compact ? "border-b border-line px-1 py-1.5 font-medium text-(--text-2)" : "h-9 whitespace-nowrap px-3 font-semibold text-fg"]} scope="col" data-insight-column={c} data-insight-locked={locked.includes(c) ? "" : undefined}>
								{#if locked.includes(c)}<span class="inline-flex items-center gap-1.5">{c}<Icon name="lock" size={14} class="flex-none text-(--text-2)" label="Only people" /></span>{:else}{c}{/if}
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each shownRows as row, i (i)}
						<tr>{#each columns as c (c)}<td class={["text-fg", compact ? "border-b border-line px-1 py-1.5" : "h-9 whitespace-nowrap border-t border-line px-3"]}>{cell(row[c])}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if rows.length > shownRows.length || result.truncated || anyLocked}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-insight-table-foot>
				{#if rows.length > shownRows.length}{rows.length - shownRows.length} more rows.{:else if result.truncated}More rows than were kept.{/if}
				{#if anyLocked}<span data-insight-lock-note>Columns with a lock are shown to you and never sent to the AI.</span>{/if}
			</p>
		{/if}
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The query answered no rows.</p>
	{/if}

	{#if sql || when}
		<footer class="flex min-w-0 flex-col gap-2">
			{#if sql}
				<details class="min-w-0">
					<summary class="flex min-h-6 cursor-pointer items-center text-(length:--text-sm)/(--lh) text-(--text-2)">Query, checked as one read-only SELECT</summary>
					<pre class="m-0 mt-1.5 overflow-x-auto rounded-(--r-2) border border-line bg-(--panel) p-2.5 font-mono text-(length:--text-sm)/(--lh) text-fg">{sql}</pre>
				</details>
			{/if}
			{#if when}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Answered {when}{result ? `, ${result.durationMs} ms` : ""}</span>{/if}
		</footer>
	{/if}
	{#if actions}<div class="flex flex-wrap gap-2">{@render actions()}</div>{/if}
</article>
