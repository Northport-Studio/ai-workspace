<script lang="ts">
	/*
	 * A data model in a doc: its tables, each with its fields (name, type, constraints, note), one row each. Keys and
	 * references to other tables are tagged. Cells are edited in place; a cell's change is sent when it is left (or on
	 * Enter), so one edit is one change. Constraints show as tags and turn into text while they are edited. Mounted by
	 * every editor.
	 *
	 * A schema starts folded: a table of more than four fields shows its first three and "Show all N fields" (unless the
	 * schema is one table of at most six). What is open is this view's only, never saved: drawn again, it is folded.
	 */
	import { constraintTags, SCHEMA_FOLDED_ROWS, tableFolds, type ConstraintKind, type SchemaField, type SchemaTable } from "../../src/doc/schema-block.ts";
	import { untrack } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		tables: SchemaTable[];
		/** Off: the tables are read, not edited. */
		editable?: boolean;
		/** The tables after an edit: a cell, a field or a table added or removed. */
		onchange?: (tables: SchemaTable[]) => void;
		/** On: every table starts open (the catalog's expanded state). Off, the default: it starts folded. */
		expanded?: boolean;
	}

	let { tables, editable = false, onchange, expanded = false }: Props = $props();

	/** The field whose constraints are being written, as text. */
	let writing = $state<{ table: number; field: number } | null>(null);

	const TAG_CLASS: Record<ConstraintKind, string> = {
		key: "border-line bg-(--press) font-semibold text-fg",
		ref: "border-transparent bg-info-bg text-info-text",
		plain: "border-line bg-(--panel) text-(--text-2)",
	};

	const COLUMNS = "grid grid-cols-[minmax(150px,1.5fr)_minmax(80px,0.8fr)_minmax(120px,1.2fr)_minmax(96px,1fr)] items-center gap-2.5 px-3";
	const EMPTY_FIELD: SchemaField = { name: "", type: "", constraints: "", note: "" };

	const tidy = (value: string) => value.replace(/\s+/g, " ").trim();

	function editTable(index: number, patch: Partial<Omit<SchemaTable, "fields">>) {
		const table = tables[index];
		if (!table || Object.entries(patch).every(([key, value]) => table[key as keyof typeof patch] === value)) return;
		onchange?.(tables.map((t, i) => (i === index ? { ...t, ...patch } : t)));
	}

	function editField(t: number, f: number, patch: Partial<SchemaField>) {
		const field = tables[t]?.fields[f];
		if (!field || Object.entries(patch).every(([key, value]) => field[key as keyof SchemaField] === value)) return;
		onchange?.(tables.map((table, i) => (i === t ? { ...table, fields: table.fields.map((x, j) => (j === f ? { ...x, ...patch } : x)) } : table)));
	}

	/** The tables opened in full, by index. Not saved: a schema drawn again starts folded. */
	let opened = $state<boolean[]>([]);
	$effect.pre(() => {
		const open = expanded;
		opened = untrack(() => tables.map(() => open));
	});
	/** Whether table `t` hides fields while folded. */
	const folding = (t: number) => !!tables[t] && tableFolds(tables, tables[t]);
	const isOpen = (t: number) => !folding(t) || !!opened[t];
	const anyFolding = $derived(tables.some((table) => tableFolds(tables, table)));
	const allOpen = $derived(tables.every((_, t) => isOpen(t)));
	const setOpen = (t: number, open: boolean) => {
		const next = [...opened];
		next[t] = open;
		opened = next;
	};
	const setAll = (open: boolean) => (opened = tables.map(() => open));

	const addField = (t: number) => {
		// The new field is the last one: open its table, so the row is there to write in.
		setOpen(t, true);
		onchange?.(tables.map((table, i) => (i === t ? { ...table, fields: [...table.fields, { ...EMPTY_FIELD }] } : table)));
	};
	const removeField = (t: number, f: number) => onchange?.(tables.map((table, i) => (i === t ? { ...table, fields: table.fields.filter((_, j) => j !== f) } : table)));
	const addTable = () => onchange?.([...tables, { name: "", note: "", fields: [{ ...EMPTY_FIELD }] }]);
	const removeTable = (t: number) => {
		opened = opened.filter((_, i) => i !== t);
		onchange?.(tables.filter((_, i) => i !== t));
	};

	const fieldCount = $derived(tables.reduce((sum, table) => sum + table.fields.length, 0));

	/** Enter keeps what is written, Escape puts back what was there; both leave the cell. A cell is one line. */
	function keydown(event: KeyboardEvent, was: string) {
		if (event.key !== "Enter" && event.key !== "Escape") return;
		const cell = event.currentTarget as HTMLTextAreaElement;
		if (event.key === "Escape") cell.value = was;
		event.preventDefault();
		cell.blur();
	}

	/** Puts the caret in the constraints cell that was just opened for writing. */
	function focusNow(node: HTMLTextAreaElement) {
		node.focus();
		node.setSelectionRange(node.value.length, node.value.length);
	}
</script>

{#snippet text(value: string, label: string, klass: string, commit: (value: string) => void, placeholder = label)}
	{#if editable}
		<textarea
			rows="1"
			class={cx("min-w-0 resize-none overflow-hidden rounded-(--r-2) border-none bg-transparent px-1 py-0.5 -mx-1 text-(length:--text-sm)/(--lh) outline-none [field-sizing:content] placeholder:text-(--text-2)/60 hover:bg-(--hover) focus:bg-(--panel) focus:ring-1 focus:ring-accent", klass)}
			aria-label={label}
			{placeholder}
			{value}
			onchange={(event) => commit(tidy(event.currentTarget.value))}
			onkeydown={(event) => keydown(event, value)}
		></textarea>
	{:else}
		<span class={cx("min-w-0 text-(length:--text-sm)/(--lh) [overflow-wrap:anywhere]", klass)}>{value}</span>
	{/if}
{/snippet}

{#snippet tags(constraints: string)}
	{#each constraintTags(constraints) as tag, i (i)}
		<span class={cx("inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh)", TAG_CLASS[tag.kind])} data-schema-tag={tag.kind}>{tag.text}</span>
	{/each}
{/snippet}

<section role="group" aria-label="Schema" class="flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg" data-schema-block>
	<div class="flex min-w-0 items-center gap-2 border-b border-line bg-(--panel) px-3 py-1.5">
		<span class="inline-flex items-center gap-1.5 text-(length:--text-sm)/(--lh) font-bold"><Icon name="table" size={14} class="text-(--text-2)" />Schema</span>
		<span class="shrink-0 whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)">{tables.length} {tables.length === 1 ? "table" : "tables"} · {fieldCount} {fieldCount === 1 ? "field" : "fields"}</span>
		<span class="flex-1"></span>
		<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden">Field · Type · Constraints · Note</span>
		{#if anyFolding}
			<button type="button" class="shrink-0 whitespace-nowrap rounded-(--r-2) bg-transparent px-1.5 py-0.5 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-expanded={allOpen} data-schema-toggle-all onclick={() => setAll(!allOpen)}>
				{allOpen ? "Show fewer" : "Show all"}
			</button>
		{/if}
	</div>
	<div class="min-w-0 overflow-x-auto">
		<div class="flex min-w-[600px] flex-col">
			{#each tables as table, t (t)}
				<div class={cx("flex flex-col", t > 0 && "border-t border-line")} role="table" aria-label={table.name || "Table"} data-schema-table={table.name}>
					<div class="group flex min-w-0 items-center gap-2.5 bg-(--panel)/60 px-3 py-1.5">
						<Icon name="layout-grid" size={14} class="shrink-0 text-(--text-2)" />
						{@render text(table.name, "Table name", "flex-none font-mono font-bold text-fg", (name) => editTable(t, { name }))}
						{@render text(table.note, "Table note", "flex-1 text-(--text-2) placeholder:opacity-0 group-hover:placeholder:opacity-100 focus:placeholder:opacity-100", (note) => editTable(t, { note }), "What it holds")}
						{#if editable}
							<IconButton label="Remove table" size={24} class="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onclick={() => removeTable(t)}><Icon name="trash-2" size={14} /></IconButton>
						{/if}
					</div>
					{#if table.fields.length}
						<div class={cx(COLUMNS, "border-t border-line py-1 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)")} role="row">
							<span role="columnheader">Field</span><span role="columnheader">Type</span><span role="columnheader">Constraints</span><span role="columnheader">Note</span>
						</div>
					{/if}
					{#each isOpen(t) ? table.fields : table.fields.slice(0, SCHEMA_FOLDED_ROWS) as field, f (f)}
						<div class={cx(COLUMNS, "group relative min-h-9 border-t border-line py-1")} role="row" data-schema-field={field.name}>
							<span role="cell" class="flex min-w-0">{@render text(field.name, "Field", "flex-1 font-mono text-fg", (name) => editField(t, f, { name }))}</span>
							<span role="cell" class="flex min-w-0">{@render text(field.type, "Type", "flex-1 font-mono text-(--text-2)", (type) => editField(t, f, { type }))}</span>
							<span role="cell" class="flex min-w-0 flex-wrap items-center gap-1">
								{#if editable && writing?.table === t && writing.field === f}
									<textarea
										rows="1"
										class="min-w-0 flex-1 resize-none overflow-hidden rounded-(--r-2) border-none bg-(--panel) px-1 py-0.5 -mx-1 font-mono text-(length:--text-sm)/(--lh) outline-none [field-sizing:content] ring-1 ring-accent"
										aria-label="Constraints"
										placeholder="pk, not null, → users"
										value={field.constraints}
										use:focusNow
										onblur={(event) => {
											writing = null;
											editField(t, f, { constraints: tidy(event.currentTarget.value) });
										}}
										onkeydown={(event) => keydown(event, field.constraints)}
									></textarea>
								{:else if editable}
									<button
										type="button"
										class="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-1 rounded-(--r-2) bg-transparent px-1 -mx-1 text-left hover:bg-(--hover)"
										aria-label="Constraints: {field.constraints || 'none'}"
										onclick={() => (writing = { table: t, field: f })}
									>
										{@render tags(field.constraints)}
										{#if !field.constraints}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)/60 opacity-0 group-hover:opacity-100">Constraints</span>{/if}
									</button>
								{:else}
									{@render tags(field.constraints)}
								{/if}
							</span>
							<span role="cell" class="flex min-w-0 items-center">
								{@render text(field.note, "Note", "flex-1 text-(--text-2)", (note) => editField(t, f, { note }), "")}
								{#if editable}
									<IconButton label="Remove field" size={24} class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onclick={() => removeField(t, f)}><Icon name="x" size={14} /></IconButton>
								{/if}
							</span>
						</div>
					{/each}
					{#if folding(t)}
						<button
							type="button"
							class="flex items-center gap-1.5 border-t border-line bg-transparent px-3 py-1 text-left text-(length:--text-sm)/(--lh) font-semibold text-fg hover:bg-(--hover)"
							aria-expanded={isOpen(t)}
							data-schema-toggle={isOpen(t) ? "fewer" : "all"}
							onclick={() => setOpen(t, !isOpen(t))}
						>
							<Icon name={isOpen(t) ? "chevron-up" : "chevron-down"} size={14} class="text-(--text-2)" />
							{#if isOpen(t)}Show fewer{:else}Show all {table.fields.length} fields<span class="font-normal text-(--text-2)">+{table.fields.length - SCHEMA_FOLDED_ROWS} more</span>{/if}
						</button>
					{/if}
					{#if editable}
						<button type="button" class="flex items-center gap-1.5 border-t border-line bg-transparent px-3 py-1 text-left text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" data-schema-add-field onclick={() => addField(t)}>
							<Icon name="plus" size={14} />Add a field
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</div>
	{#if editable}
		<button type="button" class="flex items-center gap-1.5 border-t border-line bg-transparent px-3 py-1.5 text-left text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" data-schema-add-table onclick={addTable}>
			<Icon name="plus" size={14} />Add a table
		</button>
	{/if}
</section>
