/**
 * Field access, the setting: every source of the workspace with its tables and columns, and for each column whether
 * the AI can read its values or only people do. A table has a switch of its own (off: the AI is not told the table
 * exists). A change is saved at once (`PATCH /v1/insights/sources/{id}`) and applies to every stat that has no choice
 * of its own for that column.
 */
import { SvelteSet } from "svelte/reactivity";
import type { InsightSource } from "@yard/shared/contract";
import type { ColumnAccess } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";

export type SourceTable = InsightSource["tables"][number];

export const tableKey = (table: Pick<SourceTable, "schema" | "name">) => `${table.schema}.${table.name}`;
/** A table as people read it: `users`, or `billing.invoices` outside the public schema. */
export const tableName = (table: Pick<SourceTable, "schema" | "name">) => (table.schema === "public" ? table.name : tableKey(table));

/** "6 columns, 2 only people". */
export function tableSummary(table: SourceTable): string {
	const closed = table.columns.filter((column) => column.access === "people").length;
	const columns = `${table.columns.length} ${table.columns.length === 1 ? "column" : "columns"}`;
	return closed ? `${columns}, ${closed} only people` : columns;
}

export class FieldAccessState {
	sources = $state.raw<InsightSource[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Sources whose tables are being read again. */
	readonly reading = new SvelteSet<string>();
	/** Tables whose columns are unfolded, by source and table. */
	readonly open = new SvelteSet<string>();

	constructor(
		private readonly workspaceId: string,
		private readonly toast: (text: string, tone?: "default" | "error") => void,
	) {}

	async load(): Promise<void> {
		try {
			this.sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.workspaceId } } }))).sources as InsightSource[];
			this.error = null;
			// The first table starts unfolded, so the page shows what a column's choice looks like.
			const first = this.sources.find((source) => source.tables.length);
			if (!this.loaded && first) this.open.add(`${first.id}:${tableKey(first.tables[0]!)}`);
		} catch (err) {
			this.error = (err as Error).message || "The request failed.";
		} finally {
			this.loaded = true;
		}
	}

	isOpen(source: InsightSource, table: SourceTable): boolean {
		return this.open.has(`${source.id}:${tableKey(table)}`);
	}

	toggle(source: InsightSource, table: SourceTable): void {
		const key = `${source.id}:${tableKey(table)}`;
		if (!this.open.delete(key)) this.open.add(key);
	}

	/** Shown at once; put back, with a toast, when the server refuses. */
	async #save(source: InsightSource, next: InsightSource, body: { schema: string; name: string; visible?: boolean; columns?: { name: string; access: ColumnAccess }[] }, what: string): Promise<void> {
		const put = (value: InsightSource) => (this.sources = this.sources.map((entry) => (entry.id === value.id ? value : entry)));
		put(next);
		try {
			put((await unwrap(api.PATCH("/v1/insights/sources/{id}", { params: { path: { id: source.id } }, body: { tables: [{ ...body, columns: body.columns ?? [] }] } }))) as InsightSource);
		} catch (err) {
			put(source);
			this.toast(`${what} was not changed: ${(err as Error).message || "that did not work."}`, "error");
		}
	}

	setColumn(source: InsightSource, table: SourceTable, column: string, access: ColumnAccess): Promise<void> {
		const tables = source.tables.map((entry) => (tableKey(entry) === tableKey(table) ? { ...entry, columns: entry.columns.map((c) => (c.name === column ? { ...c, access, visible: access === "ai" } : c)) } : entry));
		return this.#save(source, { ...source, tables }, { schema: table.schema, name: table.name, columns: [{ name: column, access }] }, `"${column}"`);
	}

	/** The table's own switch: off, and the AI is not told the table is there. */
	setTable(source: InsightSource, table: SourceTable, visible: boolean): Promise<void> {
		const tables = source.tables.map((entry) => (tableKey(entry) === tableKey(table) ? { ...entry, visible } : entry));
		return this.#save(source, { ...source, tables }, { schema: table.schema, name: table.name, visible }, `"${tableName(table)}"`);
	}

	/** "Read tables again": new tables and columns appear, with personal ones set to "Only people". */
	async readTables(source: InsightSource): Promise<void> {
		if (this.reading.has(source.id)) return;
		this.reading.add(source.id);
		try {
			const read = (await unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id: source.id } } }))) as InsightSource;
			this.sources = this.sources.map((entry) => (entry.id === read.id ? read : entry));
		} catch (err) {
			this.toast(`The tables of "${source.name}" could not be read: ${(err as Error).message || "the computer did not answer"}`, "error");
		} finally {
			this.reading.delete(source.id);
		}
	}
}
