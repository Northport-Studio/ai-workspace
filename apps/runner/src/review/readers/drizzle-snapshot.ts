/**
 * Drizzle snapshots (`drizzle/meta/NNNN_snapshot.json`) read by meaning: the tables, columns, indexes and foreign
 * keys that differ from the previous snapshot. The fold's proof: each one is created in the migration SQL of the
 * same pull request, and nothing else in the snapshot changed but `id` and `prevId`. Otherwise the snapshot stays
 * in Read first, with what the SQL does not explain.
 */
import type { ReviewMeaning, ReviewProof } from "@yard/shared/contract";

export const SNAPSHOT = /^(?<dir>(?:.*\/)?drizzle)\/meta\/(?<num>\d{4})_snapshot\.json$/;

type SnapshotMeaning = Extract<ReviewMeaning, { type: "snapshot" }>;
type Table = SnapshotMeaning["tables"][number];

interface SnapTable {
	name: string;
	schema?: string;
	columns?: Record<string, { name: string; type: string }>;
	indexes?: Record<string, { name?: string; columns?: unknown[] }>;
	foreignKeys?: Record<string, { name?: string; tableTo?: string; columnsFrom?: string[]; columnsTo?: string[] }>;
}

interface Snapshot {
	id?: string;
	prevId?: string;
	tables?: Record<string, SnapTable>;
	[key: string]: unknown;
}

function parse(text: string | null): Snapshot | null {
	if (!text) return null;
	try {
		const json = JSON.parse(text) as Snapshot;
		return json && typeof json === "object" ? json : null;
	} catch {
		return null;
	}
}

/** The path of the snapshot before this one: `0086` → `0085`. */
export function previousSnapshot(path: string): string | null {
	const m = SNAPSHOT.exec(path);
	if (!m) return null;
	const n = Number(m.groups!.num) - 1;
	return n < 0 ? null : `${m.groups!.dir}/meta/${String(n).padStart(4, "0")}_snapshot.json`;
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
/** Names in SQL are quoted with backticks, double quotes or not at all. */
const named = (sql: string, name: string) => new RegExp(`[\`"\\s(.]${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\`"\\s),]`).test(sql);

export function readSnapshot(path: string, previousPath: string | null, previous: string | null, after: string | null, sql: { path: string; text: string }[]): { meaning: SnapshotMeaning; proof: ReviewProof; summary: string } | null {
	const b = parse(after);
	if (!b?.tables) return null;
	const a = previous ? parse(previous) : null;
	const aTables = a?.tables ?? {};
	const bTables = b.tables;
	const allSql = sql.map((s) => s.text).join("\n");
	const tables: Table[] = [];
	const unexplained: string[] = [];
	const createsTable = (name: string) => new RegExp(`CREATE TABLE\\s+(IF NOT EXISTS\\s+)?[\`"]?(\\w+[\`"]?\\.[\`"]?)?${name}[\`"]?`, "i").test(allSql);
	for (const [key, t] of Object.entries(bTables)) {
		const old = aTables[key];
		if (old && stable(old) === stable(t)) continue;
		const cols = Object.values(t.columns ?? {});
		const oldCols = old?.columns ?? {};
		const columns = cols.map((c) => ({ name: c.name, type: c.type, status: (!oldCols[c.name] ? "new" : stable(oldCols[c.name]) !== stable(c) ? "changed" : "same") as "new" | "changed" | "same" }));
		for (const name of Object.keys(oldCols)) if (!t.columns?.[name]) columns.push({ name, type: oldCols[name]!.type, status: "removed" as never });
		const indexes = Object.keys(t.indexes ?? {}).filter((n) => !old?.indexes?.[n] || stable(old.indexes[n]) !== stable(t.indexes![n]));
		const fks = Object.entries(t.foreignKeys ?? {})
			.filter(([n]) => !old?.foreignKeys?.[n] || stable(old.foreignKeys[n]) !== stable(t.foreignKeys![n]))
			.map(([n, fk]) => `${n}${fk.tableTo ? ` → ${fk.tableTo}(${(fk.columnsTo ?? []).join(", ")})` : ""}`);
		const inSql = old ? columns.filter((c) => c.status !== "same").every((c) => named(allSql, c.name)) && indexes.every((i) => named(allSql, i)) : createsTable(t.name) && indexes.every((i) => named(allSql, i));
		if (!inSql) unexplained.push(t.name);
		tables.push({ name: t.name, status: old ? "changed" : "new", columns: columns.slice(0, 500), indexes: indexes.slice(0, 200), foreignKeys: fks.slice(0, 200), inSql });
	}
	for (const [key, t] of Object.entries(aTables)) {
		if (bTables[key]) continue;
		const inSql = new RegExp(`DROP TABLE\\s+(IF EXISTS\\s+)?[\`"]?${t.name}[\`"]?`, "i").test(allSql);
		if (!inSql) unexplained.push(t.name);
		tables.push({ name: t.name, status: "removed", columns: [], indexes: [], foreignKeys: [], inSql });
	}
	// Everything else but the ids must be as it was.
	const rest = (s: Snapshot | null) => (s ? stable(Object.fromEntries(Object.entries(s).filter(([k]) => k !== "id" && k !== "prevId" && k !== "tables"))) : "");
	const otherChanged = a ? rest(a) !== rest(b) : false;
	const meaning: SnapshotMeaning = { type: "snapshot", tables, previous: a ? previousPath : null, sql: sql.map((s) => s.path) };
	const newTables = tables.filter((t) => t.status === "new").length;
	const columns = tables.reduce((n, t) => n + t.columns.filter((c) => c.status !== "same").length, 0);
	const summary = `${newTables} new ${newTables === 1 ? "table" : "tables"}, ${tables.length - newTables} changed or removed; ${columns} columns differ from the previous snapshot.`;
	let proof: ReviewProof;
	if (!a) proof = { rule: "Created in the same pull request", holds: false, detail: `There is no previous snapshot (${previousPath ?? "none"}) to compare it with.` };
	else if (!sql.length) proof = { rule: "Created in the same pull request", holds: false, detail: "No migration SQL in this pull request creates what the snapshot adds." };
	else if (unexplained.length) proof = { rule: "Created in the same pull request", holds: false, detail: `The migration SQL does not create ${unexplained.slice(0, 6).join(", ")}${unexplained.length > 6 ? ", …" : ""}: the snapshot and the SQL disagree.` };
	else if (otherChanged) proof = { rule: "Created in the same pull request", holds: false, detail: "Something besides the tables, `id` and `prevId` changed in the snapshot." };
	else proof = { rule: "Created in the same pull request", holds: true, detail: `Every table, column and index it adds is created in ${sql.map((s) => s.path.split("/").pop()).join(", ")}, and only \`id\` and \`prevId\` otherwise changed. It opens again by itself when the snapshot and the SQL disagree.` };
	return { meaning, proof, summary };
}
