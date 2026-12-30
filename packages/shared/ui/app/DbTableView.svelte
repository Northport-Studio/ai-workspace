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

<div class={cx("flex min-h-0 min-w-0 flex-col bg-(--panel) text-fg sm:flex-row", klass)} data-db-view>
	<!-- The tables: a column beside the grid, or a strip above it on a phone. -->
	<div class="flex max-h-[96px] flex-none flex-col overflow-auto border-b border-line py-[6px] sm:max-h-none sm:w-[200px] sm:border-r sm:border-b-0" role={tables.length ? "listbox" : undefined} aria-label={tables.length ? "Tables" : undefined}>
		<span class="px-3 pb-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" role="presentation">Tables</span>
		{#each tables as table (full(table))}
			{@const on = selected === full(table)}
			<button
				type="button"
				role="option"
				aria-selected={on}
				class={cx("flex min-h-7 items-center gap-2 border-none px-3 py-1 text-left font-mono text-(length:--text-sm)/(--lh)", on ? "bg-(--press) text-fg" : "bg-transparent text-fg hover:bg-(--hover)")}
				onclick={() => onselect(table)}
				data-db-table={full(table)}
			>
				<span class="min-w-0 flex-1 truncate">{key(table)}</span>
				{#if table.rows !== null}<span class="flex-none font-sans text-(length:--text-sm)/(--lh) text-(--text-2)">{table.rows}</span>{/if}
			</button>
		{:else}
			<span class="px-[12px] py-[4px] text-(length:--text-sm)/(--lh) text-(--text-2)">{loading ? "Reading…" : "No tables."}</span>
		{/each}
	</div>

	<!-- On a short screen the whole column scrolls, so the query box is never cut off. -->
	<div class="flex min-h-0 min-w-0 flex-1 flex-col max-sm:overflow-y-auto">
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label="Rows" tabindex="0" class="relative min-h-[120px] flex-1 overflow-auto max-sm:min-h-[150px]" data-db-rows={count}>
			{#if error}
				<p class="m-0 px-[12px] py-[10px] font-mono text-(length:--text-sm)/(--lh) text-danger-text" data-db-error>{error}</p>
			{:else if rows && rows.columns.length}
				<table class="min-w-full border-collapse font-mono text-(length:--text-sm)/(--lh)">
					<thead class="sticky top-0 bg-(--panel)">
						<tr>
							{#each rows.columns as column, i (i)}
								<th class="border-b border-line px-[10px] py-[6px] text-left font-semibold whitespace-nowrap text-fg">{column}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each rows.rows as row, r (r)}
							<tr class="hover:bg-(--hover)">
								{#each row as cell, c (c)}
									<td class="max-w-[320px] truncate border-b border-line px-[10px] py-[4px] whitespace-nowrap" title={cell ?? "NULL"}>
										{#if cell === null}<span class="text-(--text-2)">NULL</span>{:else}{cell}{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			{:else if !loading}
				<p class="m-0 px-[12px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">{rows ? "No rows." : "Pick a table, or run a query."}</p>
			{/if}
			{#if loading}
				<div class="absolute right-2.5 top-2"><Spinner size={14} /></div>
			{/if}
		</div>

		{#if selected && rows}
			<div class="flex flex-none items-center gap-[8px] border-t border-line px-[12px] py-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)">
				<span>Rows {range}</span>
				<span class="flex-1"></span>
				<Button variant="ghost" size="sm" disabled={loading || offset === 0} onclick={() => onpage(Math.max(0, offset - limit))}>Previous</Button>
				<Button variant="ghost" size="sm" disabled={loading || !rows.truncated} onclick={() => onpage(offset + limit)}>Next</Button>
			</div>
		{:else if rows?.truncated}
			<div class="flex-none border-t border-line px-[12px] py-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)">Only the first {count} rows are shown.</div>
		{/if}

		<div class="flex flex-none flex-col gap-[6px] border-t border-line px-[12px] py-[8px]">
			<textarea
				class="min-h-[56px] w-full resize-y rounded-(--r-2) border border-line-strong bg-(--panel) px-2.5 py-1.5 font-mono text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2)"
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
				<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Read only. A query that writes is refused.</span>
				<Button variant="secondary" size="sm" loading={running} disabled={!query.trim()} onclick={() => onrun()}>Run</Button>
			</div>
		</div>
	</div>
</div>
