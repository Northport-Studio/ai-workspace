<script lang="ts">
	/*
	 * A CSV or TSV file of an example: the rows in a DataGrid, and a Chart of its number columns when it has any (a
	 * switch between the two). Stateless: the viewer reads the text and hands it in.
	 */
	import { Chart, DataGrid, EmptyState, Icon, type GridColumn, type GridSort } from "@yard/shared/ui";
	import { readTable, tableChart, TABLE_MAX_ROWS } from "./table.ts";

	interface Props {
		name: string;
		text: string;
		/** Only the head of the file was read. */
		truncated?: boolean;
		/** px the grid or the chart may take. */
		height?: number;
		/** What a table with number columns opens on. */
		first?: "table" | "chart";
	}

	let { name, text, truncated = false, height = 420, first = "chart" }: Props = $props();

	let picked = $state<"table" | "chart" | null>(null); // ui-state: the table or its chart, once picked
	const mode = $derived(picked ?? first);
	let sort = $state<GridSort[]>([]); // ui-state: the grid's sort, while it is open

	const table = $derived(readTable(text, name, truncated));
	const chart = $derived(tableChart(table));
	const shown = $derived(chart ? mode : "table");
	const columns = $derived<GridColumn[]>(table.columns.map((label, i) => ({ id: String(i), label, ...(table.numeric.includes(i) ? { align: "end" as const, type: "number" as const } : {}) })));
	type Row = { id: string; cells: string[] };
	const rows = $derived<Row[]>(table.rows.map((cells, i) => ({ id: String(i), cells })));
	const value = (row: Row, id: string) => {
		const i = Number(id);
		const cell = row.cells[i] ?? "";
		return table.numeric.includes(i) && cell.trim() ? Number(cell.replace(/[,%]/g, "")) : cell;
	};
</script>

<div class="tv" data-example-table>
	<div class="bar">
		{#if chart}
			<div class="p-seg sm" role="group" aria-label="Show as">
				<button type="button" aria-pressed={shown === "chart"} onclick={() => (picked = "chart")}><Icon name="chart-line" size={14} />Chart</button>
				<button type="button" aria-pressed={shown === "table"} onclick={() => (picked = "table")}><Icon name="table" size={14} />Table</button>
			</div>
		{/if}
		<span class="p-c3 p-sm p-num">{table.rows.length.toLocaleString("en")} rows · {table.columns.length} columns{table.truncated ? ` · the first ${Math.min(table.rows.length, TABLE_MAX_ROWS).toLocaleString("en")} shown` : ""}</span>
	</div>
	{#if !table.columns.length}
		<EmptyState size="sm" icon="table">{name} is empty.</EmptyState>
	{:else if shown === "chart" && chart}
		<div class="chart">
			<Chart kind="line" series={chart.series} x={chart.x} label="{name}: {chart.series.map((s) => s.label).join(', ')} by {chart.xLabel}" height={Math.max(200, height - 80)} legend />
			<p class="p-c3 p-sm cap">{chart.series.map((s) => s.label).join(", ")} by {chart.xLabel.toLowerCase()}{table.rows.length > chart.x.length ? ` (the first ${chart.x.length} rows)` : ""}</p>
		</div>
	{:else}
		<DataGrid {columns} {rows} getId={(r) => r.id} {value} {sort} onSort={(s) => (sort = s)} label={name} {height} />
	{/if}
</div>

<style>
	.tv {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-width: 0;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s3);
		flex-wrap: wrap;
	}
	.chart {
		padding: var(--s3);
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.cap {
		margin: var(--s2) 0 0;
	}
</style>
