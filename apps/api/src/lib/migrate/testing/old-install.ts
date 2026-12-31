/**
 * Test support for the lossless audit (`lossless.test.ts`): a database as an install had it before the model change
 * (every migration up to `0146`, the 147 tables of `.yard/sources/plan/inventory-data.md`), every column of every table
 * filled, and snapshots that can be compared after the upgrade.
 *
 * Each table gets two rows made from its own columns, so a table added before 0146 is seeded without anyone writing a
 * fixture for it:
 *
 *   row 0 "full"    every column has a value: unicode, a long text for bodies, set `deleted_at`/`archived_at`
 *   row 1 "sparse"  only the columns that are required and have no default; everything else null or its default
 *
 * Foreign keys point at the same row of the parent (row 1 at row 1 when the column is required, else null), so the
 * data is consistent and the later migrations can add their constraints over it. It is inserted with triggers off
 * (`session_replication_role = replica`): the order of the tables does not matter, the values are what hold together.
 */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { tempDir } from "@yard/shared/testing";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { MIGRATIONS_DIR } from "../../../db/client.ts";
import * as schema from "../../../db/schema/index.ts";
import { TABLE_RENAMES } from "../coverage.ts";

/** The first migration of the model change: everything before it is what an install had. */
export const MODEL_CHANGE_TAG = "0147_";

/** Applies the migrations before `tag` (all of them when `tag` is null). */
export async function migrateTo(client: PGlite, tag: string | null): Promise<void> {
	if (tag === null) return void (await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_DIR }));
	const folder = tempDir("yard-old-install-");
	cpSync(MIGRATIONS_DIR, folder, { recursive: true });
	const journalFile = join(folder, "meta", "_journal.json");
	const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
	journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag.startsWith(tag)));
	writeFileSync(journalFile, JSON.stringify(journal));
	await migrate(drizzle(client), { migrationsFolder: folder });
}

export interface ColumnInfo {
	name: string;
	type: string;
	udt: string;
	nullable: boolean;
	hasDefault: boolean;
	/** A generated column (`search_document.tsv`): computed, never written. */
	generated: boolean;
}
export interface TableInfo {
	name: string;
	columns: ColumnInfo[];
	pk: string[];
	/** What tells its rows apart: the primary key, else the first unique index. */
	key: string[];
	/** column → [parent table, parent column] */
	fks: Map<string, [string, string]>;
}

/** The tables of the database as they are now, with their columns, primary keys and single-column foreign keys. */
export async function introspect(client: PGlite): Promise<Map<string, TableInfo>> {
	const cols = await client.query<{ t: string; c: string; type: string; udt: string; nullable: string; def: string | null; gen: string }>(
		`select table_name t, column_name c, data_type type, udt_name udt, is_nullable nullable, column_default def, is_generated gen from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
	);
	const tables = new Map<string, TableInfo>();
	for (const r of cols.rows) {
		const t = tables.get(r.t) ?? tables.set(r.t, { name: r.t, columns: [], pk: [], key: [], fks: new Map() }).get(r.t)!;
		t.columns.push({ name: r.c, type: r.type, udt: r.udt, nullable: r.nullable === "YES", hasDefault: r.def !== null, generated: r.gen === "ALWAYS" });
	}
	const cons = await client.query<{ t: string; kind: string; cols: string[]; ref: string | null; refcols: string[] | null }>(`
		select c.conrelid::regclass::text t, c.contype kind,
			array(select a.attname from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o)::text[] cols,
			c.confrelid::regclass::text ref,
			array(select a.attname from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.o)::text[] refcols
		from pg_constraint c where c.connamespace = 'public'::regnamespace and c.contype in ('p', 'f')`);
	for (const r of cons.rows) {
		const t = tables.get(r.t.replace(/"/g, ""));
		if (!t) continue;
		if (r.kind === "p") t.pk = r.cols;
		else r.cols.forEach((c, i) => t.fks.set(c, [r.ref!.replace(/"/g, ""), r.refcols![i]!]));
	}
	// A table without a primary key is told apart by its first unique index (`action_step_result`: run and step).
	const uniques = await client.query<{ t: string; cols: string[] }>(`
		select i.indrelid::regclass::text t,
			array(select a.attname from unnest(i.indkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n order by k.o)::text[] cols
		from pg_index i join pg_class c on c.oid = i.indexrelid where i.indisunique and i.indpred is null and c.relnamespace = 'public'::regnamespace order by c.relname`);
	for (const t of tables.values()) t.key = t.pk.length ? t.pk : (uniques.rows.find((u) => u.t.replace(/"/g, "") === t.name)?.cols ?? t.columns.map((c) => c.name));
	return tables;
}

type DrizzleColumn = { name: string; enumValues?: string[]; defaultFn?: () => unknown; default?: unknown };

/** The drizzle columns of the current schema, by table and column name. */
const drizzleColumns = (() => {
	const map = new Map<string, Map<string, DrizzleColumn>>();
	for (const value of Object.values(schema)) {
		if (!is(value, PgTable)) continue;
		const cfg = getTableConfig(value);
		map.set(cfg.name, new Map(cfg.columns.map((c) => [c.name, c as unknown as DrizzleColumn])));
	}
	return map;
})();

const currentColumn = (table: string, column: string) => drizzleColumns.get(TABLE_RENAMES[table] ?? table)?.get(column);

/** Unicode that has bitten parsers before: combining marks, CJK, right-to-left, a quote, a backslash, an astral char. */
export const UNICODE = "Zoë ✓ 漢字 שלום \"q\" \\ \u{1D11E}";
/** Text columns that hold bodies get a long value (about 40 KB). */
const LONG = /^(body|text|description|content|markdown|instructions|report|note|notes|summary|message|answer|prompt)$/;
const LONG_TEXT = `${"Lorem ipsum dolor sit amet — ünïcödé ".repeat(1100)}END`;

/** Overrides where a column's value has to agree with another's (the one check constraint) or a later migration reads it. */
const SPECIAL: Record<string, (row: 0 | 1, values: Record<string, unknown>) => void> = {
	// published_port_id is null exactly when the app address (repo, app, port) is set.
	public_host: (_row, v) => {
		v.published_port_id = null;
		v.repo_id ??= ref("repo", "id", 1);
		v.app_name ??= "web";
		v.port ??= "http";
	},
};
let refFn: (table: string, column: string, row: 0 | 1) => unknown = () => null;
const ref = (table: string, column: string, row: 0 | 1) => refFn(table, column, row);

const prefixOf = (table: string, column: string): string => {
	const fn = currentColumn(table, column)?.defaultFn;
	const made = fn ? String(fn()) : "";
	const at = made.indexOf("_");
	return at > 0 ? made.slice(0, at) : table.slice(0, 3);
};

export interface SeededRow {
	table: string;
	row: 0 | 1;
	values: Record<string, unknown>;
}

/**
 * The value of `table.column` in seeded row `row`: deterministic, so a foreign key can name its parent's value without
 * the parent being inserted first.
 */
function valueOf(tables: Map<string, TableInfo>, table: string, column: string, row: 0 | 1, seen = new Set<string>()): unknown {
	const t = tables.get(table)!;
	const col = t.columns.find((c) => c.name === column)!;
	const key = `${table}.${column}`;
	const fk = t.fks.get(column);
	const required = !col.nullable && !col.hasDefault;
	if (row === 1 && !required && !t.pk.includes(column)) return undefined;
	if (fk && !seen.has(key)) {
		const [parent, pcol] = fk;
		if (parent === table && !t.pk.includes(column)) return row === 1 && col.nullable ? null : valueOf(tables, table, pcol, row, new Set([...seen, key]));
		return valueOf(tables, parent, pcol, row, new Set([...seen, key]));
	}
	const drz = currentColumn(table, column);
	const n = row + 7;
	switch (col.udt) {
		case "text": {
			if (t.pk.includes(column) && column === "id") return `${prefixOf(table, column)}_ll${row}${table.replace(/_/g, "")}`;
			if (drz?.enumValues?.length) return drz.enumValues[row % drz.enumValues.length];
			if (row === 1) return `${table}.${column}#1`;
			return LONG.test(column) ? `${UNICODE} ${table}.${column} ${LONG_TEXT}` : `${UNICODE} ${table}.${column}#0`;
		}
		case "timestamptz":
			return `2025-0${row + 3}-1${row + 1}T10:2${row}:00.123+00:00`;
		case "date":
			return `2025-0${row + 3}-1${row + 1}`;
		case "int2":
		case "int4":
		case "int8":
			return n;
		case "float4":
		case "float8":
			return n + 0.5;
		case "bool":
			return row === 0;
		case "_text":
			return row === 0 ? [UNICODE, `${table}.${column}`] : [];
		case "tsvector":
			return null;
		case "jsonb": {
			const d = drz?.default;
			if (d !== undefined && (Array.isArray(d) || (d && typeof d === "object" && !("queryChunks" in (d as object))))) return d;
			return row === 0 ? { lossless: `${table}.${column}`, text: UNICODE } : {};
		}
		default:
			throw new Error(`no seed value for ${key} (${col.udt})`);
	}
}

/** Two rows for every table (see the file comment), inserted with triggers off. Returns what was written. */
export async function seedEveryColumn(client: PGlite, tables: Map<string, TableInfo>): Promise<SeededRow[]> {
	refFn = (table, column, row) => valueOf(tables, table, column, row);
	const rows: SeededRow[] = [];
	await client.exec("set session_replication_role = replica");
	try {
		for (const t of tables.values()) {
			for (const row of [0, 1] as const) {
				const values: Record<string, unknown> = {};
				for (const c of t.columns) {
					if (c.generated) continue;
					const v = valueOf(tables, t.name, c.name, row);
					if (v !== undefined) values[c.name] = v;
				}
				SPECIAL[t.name]?.(row, values);
				const names = Object.keys(values);
				const placeholders = names.map((name, i) => {
					const col = t.columns.find((c) => c.name === name)!;
					return col.udt === "jsonb" ? `$${i + 1}::jsonb` : `$${i + 1}`;
				});
				const params = names.map((name) => {
					const col = t.columns.find((c) => c.name === name)!;
					return col.udt === "jsonb" && values[name] !== null ? JSON.stringify(values[name]) : values[name];
				});
				const sql = names.length
					? `insert into "${t.name}" (${names.map((x) => `"${x}"`).join(", ")}) values (${placeholders.join(", ")}) on conflict do nothing`
					: `insert into "${t.name}" default values`;
				await client.query(sql, params).catch((err: Error) => {
					throw new Error(`seeding ${t.name} row ${row}: ${err.message}`);
				});
				rows.push({ table: t.name, row, values });
			}
		}
	} finally {
		await client.exec("set session_replication_role = origin");
	}
	return rows;
}

/** Every row of `table` as JSON, keyed by its primary key. */
export async function snapshot(client: PGlite, table: string, pk: string[]): Promise<Map<string, Record<string, unknown>>> {
	const res = await client.query<{ k: string; j: Record<string, unknown> }>(`select (${pk.map((c) => `t."${c}"::text`).join(" || '|' || ")}) k, to_jsonb(t) j from "${table}" t`);
	return new Map(res.rows.map((r) => [r.k, r.j]));
}
