// The read-only guard for insight queries, ported from Internalize's
// insights/connector.ts. Applied when a model proposes SQL and again in the
// box right before the query runs (inside a READ ONLY transaction).

export class InsightSqlError extends Error {}

const FORBIDDEN_KEYWORDS = [
	"insert", "update", "delete", "drop", "truncate", "alter", "create", "grant", "revoke",
	"exec", "execute", "call", "copy", "vacuum", "set", "do", "merge", "lock", "listen", "notify",
];

export const INSIGHT_MAX_ROWS = 10_000;
export const INSIGHT_MAX_TIMEOUT_MS = 60_000;

/** Removes comments and literal payloads so keyword scanning only sees SQL structure. */
function stripLiterals(sql: string): string {
	let out = "";
	let i = 0;
	while (i < sql.length) {
		const two = sql.slice(i, i + 2);
		if (two === "--") {
			const end = sql.indexOf("\n", i);
			i = end === -1 ? sql.length : end;
			out += " ";
			continue;
		}
		if (two === "/*") {
			const end = sql.indexOf("*/", i + 2);
			i = end === -1 ? sql.length : end + 2;
			out += " ";
			continue;
		}
		const char = sql[i]!;
		if (char === "'" || char === '"') {
			i += 1;
			while (i < sql.length) {
				if (sql[i] === char) {
					if (sql[i + 1] === char) {
						i += 2;
						continue;
					}
					i += 1;
					break;
				}
				i += 1;
			}
			out += char === "'" ? " '' " : ' "" ';
			continue;
		}
		if (char === "$") {
			const tag = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(i));
			if (tag) {
				const marker = tag[0];
				const end = sql.indexOf(marker, i + marker.length);
				i = end === -1 ? sql.length : end + marker.length;
				out += " '' ";
				continue;
			}
		}
		out += char;
		i += 1;
	}
	return out;
}

/** Throws unless `sql` is a single read-only SELECT (or CTE) statement. */
export function validateSelectSql(sql: string): void {
	if (typeof sql !== "string" || !sql.trim()) throw new InsightSqlError("Query is empty");
	const stripped = stripLiterals(sql).trim();
	const normalized = stripped.toLowerCase();
	if (!normalized.startsWith("select") && !normalized.startsWith("with")) {
		throw new InsightSqlError("Only SELECT queries are allowed: the query must start with SELECT or WITH");
	}
	if (/;\s*\S/.test(stripped)) throw new InsightSqlError("Multiple statements are not allowed");
	for (const keyword of FORBIDDEN_KEYWORDS) {
		if (new RegExp(`\\b${keyword}\\b`, "i").test(normalized)) {
			throw new InsightSqlError(`Query contains forbidden keyword: ${keyword.toUpperCase()}`);
		}
	}
}

/** Wraps a validated SELECT so the row cap applies before rows reach memory. */
export function boundedSelect(sql: string, maxRows: number): string {
	const inner = sql.trim().replace(/;\s*$/, "");
	return `SELECT * FROM (${inner}) AS insight_result LIMIT ${Math.trunc(maxRows) + 1}`;
}
