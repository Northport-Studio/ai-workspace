<script lang="ts" module>
	export interface DbTableItem {
		schema: string;
		name: string;
		/** An estimate; null when the engine does not say. */
		rows: number | null;
	}

	export interface DbRowsView {
		columns: string[];
		rows: (string | null)[][];
		/** More rows exist than were returned. */
		truncated: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		tables: DbTableItem[];
		/** `schema.name` of the table on screen; null while a query result shows. */
		selected: string | null;
		/** What the grid shows: the selected table's page, or the last query's result. */
		rows: DbRowsView | null;
		/** First row of the page on screen. */
		offset?: number;
		limit?: number;
		loading?: boolean;
		error?: string | null;
		query: string;
		/** The query is running. */
		running?: boolean;
		onselect: (table: DbTableItem) => void;
		onpage: (offset: number) => void;
		onquerychange: (sql: string) => void;
		onrun: () => void;
		class?: string;
	}

	let { tables, selected, rows, offset = 0, limit = 50, loading = false, error = null, query, running = false, onselect, onpage, onquerychange, onrun, class: klass = "" }: Props = $props();

	const key = (table: DbTableItem) => (table.schema && table.schema !== "public" ? `${table.schema}.${table.name}` : table.name);
	const full = (table: DbTableItem) => `${table.schema}.${table.name}`;
	const count = $derived(rows?.rows.length ?? 0);
	const range = $derived(count ? `${offset + 1}–${offset + count}` : "none");
</script>

<div class={cx("flex min-h-0 min-w-0 flex-col bg-paper text-ink sm:flex-row", klass)} data-db-view>
	<!-- The tables: a column beside the grid, or a strip above it on a phone. -->
	<div class="flex max-h-[96px] flex-none flex-col overflow-auto border-b border-paper-line py-[6px] sm:max-h-none sm:w-[200px] sm:border-r sm:border-b-0" role="listbox" aria-label="Tables">
		<span class="px-[12px] pb-[4px] font-mono text-[10px] tracking-[.06em] text-ink-5">TABLES</span>
		{#each tables as table (full(table))}
			{@const on = selected === full(table)}
			<button
				type="button"
				role="option"
				aria-selected={on}
				class={cx("flex items-baseline gap-[8px] border-none px-[12px] py-[4px] text-left font-mono text-[12px]", on ? "bg-paper-selected text-ink" : "bg-transparent text-ink-2 hover:bg-paper-fill")}
				onclick={() => onselect(table)}
				data-db-table={full(table)}
			>
				<span class="min-w-0 flex-1 truncate">{key(table)}</span>
				{#if table.rows !== null}<span class="flex-none text-[10.5px] text-ink-5">{table.rows}</span>{/if}
			</button>
		{:else}
			<span class="px-[12px] py-[4px] text-[12px] text-ink-5">{loading ? "Reading…" : "No tables."}</span>
		{/each}
	</div>

	<!-- On a short screen the whole column scrolls, so the query box is never cut off. -->
	<div class="flex min-h-0 min-w-0 flex-1 flex-col max-sm:overflow-y-auto">
		<div class="relative min-h-[120px] flex-1 overflow-auto max-sm:min-h-[150px]" data-db-rows={count}>
			{#if error}
				<p class="m-0 px-[12px] py-[10px] font-mono text-[12px] text-paper-red" data-db-error>{error}</p>
			{:else if rows && rows.columns.length}
				<table class="min-w-full border-collapse font-mono text-[11.5px]">
					<thead class="sticky top-0 bg-paper-white">
						<tr>
							{#each rows.columns as column, i (i)}
								<th class="border-b border-paper-line-2 px-[10px] py-[6px] text-left font-semibold whitespace-nowrap text-ink-2">{column}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each rows.rows as row, r (r)}
							<tr class="hover:bg-paper-fill">
								{#each row as cell, c (c)}
									<td class="max-w-[320px] truncate border-b border-paper-line px-[10px] py-[4px] whitespace-nowrap" title={cell ?? "NULL"}>
										{#if cell === null}<span class="text-ink-5">NULL</span>{:else}{cell}{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			{:else if !loading}
				<p class="m-0 px-[12px] py-[10px] text-[12px] text-ink-5">{rows ? "No rows." : "Pick a table, or run a query."}</p>
			{/if}
			{#if loading}
				<div class="absolute top-[8px] right-[10px]"><Spinner size={10} /></div>
			{/if}
		</div>

		{#if selected && rows}
			<div class="flex flex-none items-center gap-[8px] border-t border-paper-line px-[12px] py-[6px] text-[11.5px] text-ink-4">
				<span class="font-mono">rows {range}</span>
				<span class="flex-1"></span>
				<Button variant="ghost" size="xs" disabled={loading || offset === 0} onclick={() => onpage(Math.max(0, offset - limit))}>Previous</Button>
				<Button variant="ghost" size="xs" disabled={loading || !rows.truncated} onclick={() => onpage(offset + limit)}>Next</Button>
			</div>
		{:else if rows?.truncated}
			<div class="flex-none border-t border-paper-line px-[12px] py-[6px] text-[11.5px] text-ink-4">Only the first {count} rows are shown.</div>
		{/if}

		<div class="flex flex-none flex-col gap-[6px] border-t border-paper-line px-[12px] py-[8px]">
			<textarea
				class="min-h-[54px] w-full resize-y rounded-[8px] border border-paper-line-3 bg-paper-white px-[10px] py-[7px] font-mono text-[12px] text-ink outline-none placeholder:text-ink-5 focus:border-paper-accent"
				rows="2"
				spellcheck="false"
				placeholder="select * from users limit 20"
				aria-label="Query"
				value={query}
				oninput={(event) => onquerychange(event.currentTarget.value)}
				onkeydown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						if (query.trim()) onrun();
					}
				}}
			></textarea>
			<div class="flex flex-wrap items-center gap-[8px]">
				<span class="min-w-0 flex-1 text-[11.5px] text-ink-5">Read only. A query that writes is refused.</span>
				<Button variant="outline" size="xs" loading={running} disabled={!query.trim()} onclick={() => onrun()}>Run</Button>
			</div>
		</div>
	</div>
</div>
