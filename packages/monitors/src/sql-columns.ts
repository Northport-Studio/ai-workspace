/**
 * Which result columns of a SELECT are made from given source columns, by the query's text alone.
 *
 * Field access matches a result column to a source column by name. A query can rename one (`email AS contact`) or
 * compute from one (`lower(email) AS key`), and the new name matches nothing. This walks the select lists of the query
 * (at every depth, so through CTEs and subqueries) and returns the output names that are fed by one of the `seeds`,
 * directly or through another output name. It errs towards more names: a caller withholds these from a model until a
 * person decides.
 *
 * It is not a SQL parser. Where the text cannot be read (an unterminated string, no select list), it answers `"all"`.
 */

type Token = { kind: "ident"; text: string; quoted: boolean; qualifier: boolean; call: boolean } | { kind: "punct"; text: "(" | ")" | "," | "*" };

/** Words that end a select list at their own depth. */
const LIST_END = new Set(["from", "where", "group", "having", "window", "order", "limit", "offset", "fetch", "union", "intersect", "except", "for", "into"]);

/** Words of the language and common type names: never a column's own name unless the caller seeds them. */
const WORDS = new Set([
	"select", "as", "case", "when", "then", "else", "end", "and", "or", "not", "null", "is", "in", "like", "ilike", "similar", "between", "distinct", "all", "any", "some", "exists", "true", "false", "unknown",
	"over", "partition", "by", "asc", "desc", "nulls", "first", "last", "filter", "within", "rows", "range", "preceding", "following", "unbounded", "current", "row", "cast", "at", "zone", "with", "without", "recursive", "lateral", "on", "using", "join", "inner", "left", "right", "full", "outer", "cross", "natural", "array", "both", "leading", "trailing", "escape", "collate", "only", "ties",
	"text", "varchar", "char", "character", "varying", "int", "int2", "int4", "int8", "integer", "smallint", "bigint", "numeric", "decimal", "real", "double", "precision", "float", "float4", "float8", "boolean", "bool", "date", "time", "timestamp", "timestamptz", "interval", "json", "jsonb", "uuid", "bytea", "year", "month", "day", "hour", "minute", "second", "week", "quarter", "epoch",
]);

function tokenize(sql: string): Token[] | null {
	const out: Token[] = [];
	let i = 0;
	const n = sql.length;
	while (i < n) {
		const ch = sql[i]!;
		const two = sql.slice(i, i + 2);
		if (/\s/.test(ch)) {
			i++;
		} else if (two === "--") {
			const end = sql.indexOf("\n", i);
			i = end === -1 ? n : end;
		} else if (two === "/*") {
			const end = sql.indexOf("*/", i + 2);
			if (end === -1) return null;
			i = end + 2;
		} else if (ch === "'") {
			// A string, with '' for a quote inside. E'…' strings escape with a backslash: both are stepped over.
			i++;
			for (;;) {
				if (i >= n) return null;
				if (sql[i] === "\\" && i + 1 < n) i += 2;
				else if (sql[i] === "'" && sql[i + 1] === "'") i += 2;
				else if (sql[i] === "'") break;
				else i++;
			}
			i++;
		} else if (ch === '"') {
			let text = "";
			i++;
			for (;;) {
				if (i >= n) return null;
				if (sql[i] === '"' && sql[i + 1] === '"') (text += '"'), (i += 2);
				else if (sql[i] === '"') break;
				else text += sql[i++];
			}
			i++;
			out.push({ kind: "ident", text: text.toLowerCase(), quoted: true, qualifier: false, call: false });
		} else if (ch === "$" && /^\$[A-Za-z_0-9]*\$/.test(sql.slice(i))) {
			const marker = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(i))![0];
			const end = sql.indexOf(marker, i + marker.length);
			if (end === -1) return null;
			i = end + marker.length;
		} else if (/[A-Za-z_\u0080-￿]/.test(ch)) {
			let j = i + 1;
			while (j < n && /[A-Za-z0-9_$\u0080-￿]/.test(sql[j]!)) j++;
			out.push({ kind: "ident", text: sql.slice(i, j).toLowerCase(), quoted: false, qualifier: false, call: false });
			i = j;
		} else if (ch === ".") {
			// `u.email`, `public.users.email`: what stands before the dot names a table, not a column.
			const before = out[out.length - 1];
			if (before?.kind === "ident" && /[A-Za-z_"*\u0080-￿]/.test(sql[i + 1] ?? "")) before.qualifier = true;
			i++;
		} else if (ch === "(" || ch === ")" || ch === "," || ch === "*") {
			const before = out[out.length - 1];
			if (ch === "(" && before?.kind === "ident" && !before.quoted && !WORDS.has(before.text)) before.call = true;
			out.push({ kind: "punct", text: ch });
			i++;
		} else i++;
	}
	return out;
}

interface Item {
	/** Every column-like name in the item, at any depth inside it. */
	names: Set<string>;
	/** Function names called in the item: what an item without an alias is named after. */
	calls: Set<string>;
	/** The name after a top-level AS; null when the item has none. */
	alias: string | null;
	star: boolean;
}

/** The items of every select list in the query, innermost included. Null: the text could not be read. */
function selectItems(sql: string): Item[] | null {
	const tokens = tokenize(sql);
	if (!tokens) return null;
	const items: Item[] = [];
	/** One per open parenthesis (and one for the statement): the select list being read at that depth, if any. */
	const frames: { item: Item | null; listing: boolean; afterAs: boolean }[] = [{ item: null, listing: false, afterAs: false }];
	const fresh = (): Item => ({ names: new Set(), calls: new Set(), alias: null, star: false });
	const close = (frame: (typeof frames)[number]) => {
		if (frame.item) items.push(frame.item);
		frame.item = null;
	};
	for (let k = 0; k < tokens.length; k++) {
		const token = tokens[k]!;
		const frame = frames[frames.length - 1]!;
		if (token.kind === "punct") {
			if (token.text === "(") frames.push({ item: null, listing: false, afterAs: false });
			else if (token.text === ")") {
				if (frames.length === 1) return null;
				close(frame);
				frames.pop();
			} else if (token.text === ",") {
				if (frame.listing) (close(frame), (frame.item = fresh()));
			} else if (frame.listing && frame.item) {
				// `*` and `t.*` bring columns under their own names; `count(*)` is inside a call's parentheses, not here.
				const before = tokens[k - 1];
				if (!before || before.kind === "punct" || before.qualifier || before.text === "select" || before.text === "distinct" || before.text === "all") frame.item.star = true;
			}
			frame.afterAs = false;
			continue;
		}
		const word = token.quoted ? "" : token.text;
		if (word === "select") {
			close(frame);
			frame.listing = true;
			frame.item = fresh();
			continue;
		}
		if (frame.listing && LIST_END.has(word)) {
			// `a IS DISTINCT FROM b` is a comparison inside an item, not the end of the list.
			const before = tokens[k - 1];
			if (!(word === "from" && before?.kind === "ident" && !before.quoted && before.text === "distinct" && tokens[k - 2]?.kind === "ident" && (tokens[k - 2] as { text: string }).text !== "select")) {
				close(frame);
				frame.listing = false;
				continue;
			}
		}
		if (frame.listing && frame.item && word === "as") {
			frame.afterAs = true;
			continue;
		}
		if (frame.listing && frame.item && frame.afterAs) {
			frame.item.alias = token.text;
			frame.afterAs = false;
			continue;
		}
		if (token.qualifier) continue;
		// A name inside nested parentheses belongs to every item that is open around it.
		for (const open of frames) {
			if (!open.item) continue;
			if (token.call) open.item.calls.add(token.text);
			else if (token.quoted || !(WORDS.has(token.text) || LIST_END.has(token.text))) open.item.names.add(token.text);
		}
	}
	if (frames.length !== 1) return null;
	close(frames[0]!);
	return items;
}

/**
 * The output names of `sql` that are made from one of `seeds` (column names, compared without case). `"all"` when the
 * query could not be read: treat every column as made from them.
 */
export function outputsFrom(sql: string, seeds: Iterable<string>): Set<string> | "all" {
	const seeded = new Set([...seeds].map((s) => s.toLowerCase()));
	if (!seeded.size) return new Set();
	const items = selectItems(sql);
	if (!items || !items.length) return "all";
	const tainted = new Set<string>();
	const reads = (item: Item) => [...item.names].some((name) => seeded.has(name) || tainted.has(name));
	for (let changed = true; changed; ) {
		changed = false;
		for (const item of items) {
			if (!reads(item)) continue;
			// With an alias the item has one name. Without one it is named after its column, its function or its type:
			// every name in it is taken, and the name Postgres gives an expression it cannot name.
			const outs = item.alias !== null ? [item.alias] : [...item.names, ...item.calls, "?column?"];
			for (const name of outs) if (!tainted.has(name)) (tainted.add(name), (changed = true));
		}
	}
	return tainted;
}

/** The ones of these tables the query's text names (`users`; a schema before it is not looked at). Null: the text could not be read. */
export function tablesNamed<T extends { name: string }>(sql: string, tables: T[]): T[] | null {
	if (!tables.length) return [];
	const tokens = tokenize(sql);
	if (!tokens) return null;
	const seen = new Set(tokens.flatMap((t) => (t.kind === "ident" ? [t.text] : [])));
	return tables.filter((t) => seen.has(t.name.toLowerCase()));
}

/** Whether the query's text names one of these tables; true as well when the text could not be read. */
export function namesTable(sql: string, tables: { name: string }[]): boolean {
	const named = tablesNamed(sql, tables);
	return named === null || named.length > 0;
}
