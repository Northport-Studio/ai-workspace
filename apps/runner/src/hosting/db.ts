/**
 * The read-only data browser (`app.db.*`): `psql`, `mysql` and `redis-cli`
 * run inside the database's own container with `docker exec`, so no port
 * is ever published. Credentials travel in the exec's environment
 * (`PGPASSWORD`, `MYSQL_PWD`, `REDISCLI_AUTH`), never in argv; SQL goes on
 * stdin.
 *
 * - A table name must be in the catalogue (information_schema, or for Redis
 *   an existing key) and is then quoted, never pasted.
 * - A query is one statement that starts with a reading keyword, has no
 *   client commands (`\…`), and runs in a read-only transaction with a
 *   statement timeout; the exec itself is cut after 10 s. A write fails in
 *   the transaction even when it hides in a CTE.
 * - Redis takes only commands from a list of reading ones.
 *
 * Output formats (not verified against real clients here): `psql --csv`
 * with a random null marker, `mysql --xml` (NULL is `xsi:nil`), and
 * `redis-cli --json` (Redis 7).
 */
import type { DbCredentials, DbEngine, DbRows, DbTable } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import type { Docker } from "./docker.ts";

const EXEC_TIMEOUT_MS = 10_000;
const REDIS_SCAN_CAP = 1000;

export interface DbTarget {
	container: string;
	engine: DbEngine;
	db: DbCredentials | null;
}

// ---------------------------------------------------------------- SQL checks

/**
 * The SQL with comments and quoted text blanked (same length, so positions match), so `;`, `\` and keywords are
 * seen only where they count.
 */
export function sqlSkeleton(sql: string, engine: "postgres" | "mysql"): string {
	const blank = (from: number, to: number) => sql.slice(from, to).replace(/[^\n]/g, " ");
	let out = "";
	let i = 0;
	while (i < sql.length) {
		const c = sql[i]!;
		const two = sql.slice(i, i + 2);
		if (two === "--" || (engine === "mysql" && c === "#")) {
			const end = sql.indexOf("\n", i);
			const stop = end === -1 ? sql.length : end;
			out += blank(i, stop);
			i = stop;
			continue;
		}
		if (two === "/*") {
			const end = sql.indexOf("*/", i + 2);
			if (end === -1) throw new RpcError("invalid_query", "an unterminated comment");
			out += blank(i, end + 2);
			i = end + 2;
			continue;
		}
		if (c === "'" || c === '"' || (engine === "mysql" && c === "`")) {
			let j = i + 1;
			for (;;) {
				if (j >= sql.length) throw new RpcError("invalid_query", "an unterminated quote");
				if (engine === "mysql" && sql[j] === "\\") {
					j += 2;
					continue;
				}
				if (sql[j] === c) {
					if (sql[j + 1] === c) {
						j += 2;
						continue;
					}
					break;
				}
				j++;
			}
			out += `${c === "'" ? "'" : "x"}${blank(i + 1, j)}${c === "'" ? "'" : "x"}`;
			i = j + 1;
			continue;
		}
		if (engine === "postgres" && c === "$") {
			const tag = /^\$[A-Za-z_]?[A-Za-z0-9_]*\$/.exec(sql.slice(i))?.[0];
			if (tag) {
				const end = sql.indexOf(tag, i + tag.length);
				if (end === -1) throw new RpcError("invalid_query", "an unterminated dollar quote");
				out += `'${blank(i + 1, end + tag.length - 1)}'`;
				i = end + tag.length;
				continue;
			}
		}
		out += c;
		i++;
	}
	return out;
}

const READ_KEYWORDS = ["select", "with", "explain", "show", "values", "table", "describe", "desc"];

/** Throws unless `sql` is one reading statement; answers it without a trailing `;`. */
export function checkReadQuery(sql: string, engine: "postgres" | "mysql"): { sql: string; wrap: boolean } {
	const skeleton = sqlSkeleton(sql, engine);
	const end = /;?\s*$/.exec(skeleton)?.index ?? skeleton.length;
	const body = skeleton.slice(0, end);
	if (body.includes(";")) throw new RpcError("read_only", "one statement at a time");
	if (body.includes("\\")) throw new RpcError("read_only", "client commands are not allowed");
	const first = (/^[\s(]*([A-Za-z]+)/.exec(body)?.[1] ?? "").toLowerCase();
	if (!READ_KEYWORDS.includes(first)) throw new RpcError("read_only", "the data browser only reads: start with SELECT, WITH, EXPLAIN, SHOW or VALUES");
	if (engine === "mysql" && /\binto\s+(outfile|dumpfile)\b/i.test(body)) throw new RpcError("read_only", "the data browser only reads");
	if (engine === "postgres" && /\bcopy\b/i.test(body) && first !== "select") throw new RpcError("read_only", "the data browser only reads");
	// The original text up to its trailing semicolon; trailing comments go with it.
	return { sql: sql.slice(0, end).trim(), wrap: ["select", "with", "values", "table"].includes(first) };
}

export const quotePg = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const quoteMy = (s: string) => `\`${s.replace(/`/g, "``")}\``;

/** Finds a table in the catalogue by `schema.name` or a name that is unique. */
export function findTable(tables: DbTable[], wanted: string): DbTable {
	const exact = tables.find((t) => `${t.schema}.${t.name}` === wanted);
	if (exact) return exact;
	const byName = tables.filter((t) => t.name === wanted);
	if (byName.length === 1) return byName[0]!;
	throw new RpcError("not_found", "no such table");
}

// ---------------------------------------------------------------- output parsers

/** RFC 4180 CSV as psql writes it. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	let i = 0;
	let any = false;
	while (i < text.length) {
		const c = text[i]!;
		if (quoted) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i += 2;
					continue;
				}
				quoted = false;
				i++;
				continue;
			}
			field += c;
			i++;
			continue;
		}
		if (c === '"') {
			quoted = true;
			any = true;
			i++;
		} else if (c === ",") {
			row.push(field);
			field = "";
			any = true;
			i++;
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && text[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
			any = false;
			i++;
		} else {
			field += c;
			any = true;
			i++;
		}
	}
	if (any || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** The first result set of `mysql --xml`. */
export function parseMysqlXml(text: string): { columns: string[]; rows: (string | null)[][] } {
	const set = /<resultset\b[^>]*>([\s\S]*?)<\/resultset>/.exec(text)?.[1] ?? "";
	const columns: string[] = [];
	const rows: (string | null)[][] = [];
	for (const rowMatch of set.matchAll(/<row>([\s\S]*?)<\/row>/g)) {
		const row: (string | null)[] = [];
		const first = rows.length === 0;
		for (const f of rowMatch[1]!.matchAll(/<field name="([^"]*)"(\s+xsi:nil="true")?\s*(?:\/>|>([\s\S]*?)<\/field>)/g)) {
			if (first) columns.push(unxml(f[1]!));
			row.push(f[2] ? null : unxml(f[3] ?? ""));
		}
		rows.push(row);
	}
	return { columns, rows };
}

const str = (v: unknown): string | null => (v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v));

/** `redis-cli --json` output of one command as rows. */
export function redisRows(command: string, output: string): { columns: string[]; rows: (string | null)[][] } {
	let value: unknown;
	try {
		value = JSON.parse(output.trim() || "null");
	} catch {
		value = output.trim();
	}
	const cmd = command.toUpperCase();
	if (value !== null && typeof value === "object" && !Array.isArray(value)) return { columns: ["field", "value"], rows: Object.entries(value).map(([k, v]) => [k, str(v)]) };
	if (!Array.isArray(value)) return { columns: ["value"], rows: [[str(value)]] };
	// RESP2 replies to HGETALL / WITHSCORES come flat: pair them up.
	if (cmd === "HGETALL" && value.every((v) => !Array.isArray(v))) {
		const rows: (string | null)[][] = [];
		for (let i = 0; i < value.length; i += 2) rows.push([str(value[i]), str(value[i + 1])]);
		return { columns: ["field", "value"], rows };
	}
	if (cmd === "SCAN" && value.length === 2 && Array.isArray(value[1])) return { columns: ["key"], rows: (value[1] as unknown[]).map((k) => [str(k)]) };
	if (value.some((v) => Array.isArray(v))) {
		const width = Math.max(...value.map((v) => (Array.isArray(v) ? v.length : 1)));
		return { columns: Array.from({ length: width }, (_, i) => (i === 0 ? "value" : `value ${i + 1}`)), rows: value.map((v) => (Array.isArray(v) ? v.map(str) : [str(v)])) };
	}
	return { columns: ["value"], rows: value.map((v) => [str(v)]) };
}

export const REDIS_READ_COMMANDS = ["GET", "HGETALL", "LRANGE", "SMEMBERS", "ZRANGE", "TYPE", "TTL", "SCAN", "KEYS", "EXISTS", "STRLEN", "HGET", "MGET"];

/** Splits a Redis command line into words, with "double" and 'single' quotes. */
export function redisWords(line: string): string[] {
	const words: string[] = [];
	const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
	for (const m of line.matchAll(re)) words.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3]!));
	return words;
}

// ---------------------------------------------------------------- running

function cap(rows: (string | null)[][], limit: number, columns: string[]): DbRows {
	return { columns, rows: rows.slice(0, limit), truncated: rows.length > limit };
}

export class DbBrowser {
	constructor(private readonly docker: Docker) {}

	private async exec(t: DbTarget, argv: string[], env: Record<string, string>, stdin?: string): Promise<string> {
		const envFlags = Object.keys(env).flatMap((k) => ["-e", k]);
		const r = await this.docker.run(["exec", ...(stdin !== undefined ? ["-i"] : []), ...envFlags, t.container, ...argv], { env, stdin, timeoutMs: EXEC_TIMEOUT_MS });
		if (r.code === 124) throw new RpcError("timeout", "the query took longer than 10 s");
		if (r.code !== 0) {
			const message = (r.stderr || r.stdout).trim().split("\n").slice(-3).join("\n").slice(0, 2000) || `exit ${r.code}`;
			if (/read-only transaction|READ ONLY transaction|read only/i.test(message)) throw new RpcError("read_only", message);
			if (/No such container|is not running/i.test(message)) throw new RpcError("not_running", "the database is not running");
			throw new RpcError("query_failed", message);
		}
		return r.stdout;
	}

	private async psql(t: DbTarget, script: string): Promise<{ columns: string[]; rows: (string | null)[][] }> {
		const marker = `\u0001null-${crypto.randomUUID()}`;
		const db = t.db ?? { user: "postgres", password: "", database: "postgres" };
		const out = await this.exec(t, ["psql", "-X", "-q", "--csv", "-v", "ON_ERROR_STOP=1", "-P", `null=${marker}`, "-U", db.user, "-d", db.database, "-f", "-"], db.password ? { PGPASSWORD: db.password } : {}, script);
		const [columns = [], ...rows] = parseCsv(out);
		return { columns, rows: rows.map((r) => r.map((v) => (v === marker ? null : v))) };
	}

	private async mysql(t: DbTarget, script: string): Promise<{ columns: string[]; rows: (string | null)[][] }> {
		const db = t.db ?? { user: "root", password: "", database: "mysql" };
		const out = await this.exec(t, ["mysql", "--xml", "-u", db.user, "-D", db.database], db.password ? { MYSQL_PWD: db.password } : {}, script);
		return parseMysqlXml(out);
	}

	private async redis(t: DbTarget, words: string[]): Promise<string> {
		return this.exec(t, ["redis-cli", "--json", ...words], t.db?.password ? { REDISCLI_AUTH: t.db.password } : {});
	}

	async tables(t: DbTarget): Promise<DbTable[]> {
		if (t.engine === "postgres") {
			const { rows } = await this.psql(
				t,
				`SELECT t.table_schema, t.table_name, c.reltuples::bigint
FROM information_schema.tables t
LEFT JOIN pg_namespace n ON n.nspname = t.table_schema
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.table_name
WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema') AND t.table_type IN ('BASE TABLE', 'VIEW')
ORDER BY 1, 2;`,
			);
			return rows.map(([schema, name, n]) => ({ schema: schema ?? "", name: name ?? "", rows: n === null || n === undefined || Number(n) < 0 ? null : Number(n) }));
		}
		if (t.engine === "mysql") {
			const { rows } = await this.mysql(t, "SELECT table_schema, table_name, table_rows FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY 1, 2;");
			return rows.map(([schema, name, n]) => ({ schema: schema ?? "", name: name ?? "", rows: n === null || n === undefined ? null : Number(n) }));
		}
		const out = await this.exec(t, ["redis-cli", "--scan", "--count", "1000"], t.db?.password ? { REDISCLI_AUTH: t.db.password } : {});
		const keys = [...new Set(out.split("\n").filter(Boolean))].slice(0, REDIS_SCAN_CAP).sort();
		return keys.map((k) => ({ schema: "db0", name: k, rows: null }));
	}

	async rows(t: DbTarget, table: string, offset: number, limit: number): Promise<DbRows> {
		if (t.engine === "redis") {
			const key = table.startsWith("db0.") && !(await this.keyExists(t, table)) ? table.slice(4) : table;
			if (!(await this.keyExists(t, key))) throw new RpcError("not_found", "no such key");
			const type = JSON.parse((await this.redis(t, ["TYPE", key])).trim() || '""') as string;
			const end = String(offset + limit);
			if (type === "string") return cap(redisRows("GET", await this.redis(t, ["GET", key])).rows, limit, ["value"]);
			if (type === "hash") {
				const r = redisRows("HGETALL", await this.redis(t, ["HGETALL", key]));
				return cap(r.rows.slice(offset), limit, r.columns);
			}
			if (type === "list") return cap(redisRows("LRANGE", await this.redis(t, ["LRANGE", key, String(offset), end])).rows, limit, ["value"]);
			if (type === "set") return cap(redisRows("SMEMBERS", await this.redis(t, ["SMEMBERS", key])).rows.slice(offset), limit, ["value"]);
			if (type === "zset") {
				const r = redisRows("ZRANGE", await this.redis(t, ["ZRANGE", key, String(offset), end, "WITHSCORES"]));
				return cap(r.rows, limit, ["member", "score"]);
			}
			return { columns: ["type"], rows: [[type]], truncated: false };
		}
		const found = findTable(await this.tables(t), table);
		if (t.engine === "postgres") {
			const r = await this.psql(t, `SELECT * FROM ${quotePg(found.schema)}.${quotePg(found.name)} LIMIT ${limit + 1} OFFSET ${offset};`);
			return cap(r.rows, limit, r.columns);
		}
		const r = await this.mysql(t, `SELECT * FROM ${quoteMy(found.schema)}.${quoteMy(found.name)} LIMIT ${limit + 1} OFFSET ${offset};`);
		return cap(r.rows, limit, r.columns);
	}

	private async keyExists(t: DbTarget, key: string): Promise<boolean> {
		return Number((await this.redis(t, ["EXISTS", key])).trim()) > 0;
	}

	async query(t: DbTarget, sql: string, limit: number): Promise<DbRows> {
		if (t.engine === "redis") {
			const words = redisWords(sql.trim());
			const cmd = (words[0] ?? "").toUpperCase();
			if (!REDIS_READ_COMMANDS.includes(cmd)) throw new RpcError("read_only", `the data browser only reads: ${REDIS_READ_COMMANDS.join(", ")}`);
			const r = redisRows(cmd, await this.redis(t, [cmd, ...words.slice(1)]));
			return cap(r.rows, limit, r.columns);
		}
		const checked = checkReadQuery(sql, t.engine);
		if (t.engine === "postgres") {
			const statement = checked.wrap ? `SELECT * FROM (\n${checked.sql}\n) AS yard_query LIMIT ${limit + 1}` : checked.sql;
			const r = await this.psql(t, `BEGIN;\nSET TRANSACTION READ ONLY;\nSET LOCAL statement_timeout = '10s';\n${statement}\n;\nROLLBACK;\n`);
			return cap(r.rows, limit, r.columns);
		}
		const r = await this.mysql(t, `SET SESSION sql_select_limit = ${limit + 1};\nSET SESSION max_execution_time = 10000;\nSTART TRANSACTION READ ONLY;\n${checked.sql}\n;\nROLLBACK;\n`);
		return cap(r.rows, limit, r.columns);
	}
}
