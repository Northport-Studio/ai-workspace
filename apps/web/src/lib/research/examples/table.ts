/**
 * A CSV or TSV file as a table (RFC 4180 quoting: `"a, b"`, `""` for a quote, line breaks inside quotes), which of its
 * columns are numbers, and those as chart series over the first column that is not. Pure; the files viewer draws it
 * with DataGrid and Chart.
 */

/** Rows read at most; the rest is said to be cut. */
export const TABLE_MAX_ROWS = 5000;
/** Series a chart draws at most (Chart's palette has eight). */
export const CHART_MAX_SERIES = 8;

export interface Table {
	columns: string[];
	rows: string[][];
	/** Indexes of the columns whose every filled cell is a number (and that have at least one). */
	numeric: number[];
	/** More rows than `TABLE_MAX_ROWS`, or the file was read only in part. */
	truncated: boolean;
}

/** Splits delimited text into rows of cells. */
export function parseDelimited(text: string, sep: string, maxRows = TABLE_MAX_ROWS + 1): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;
	let i = 0;
	const src = text.replace(/^﻿/, "");
	const push = () => {
		row.push(cell);
		cell = "";
	};
	const end = () => {
		push();
		if (!(row.length === 1 && row[0] === "")) rows.push(row);
		row = [];
	};
	while (i < src.length && rows.length < maxRows) {
		const ch = src[i]!;
		if (quoted) {
			if (ch === '"' && src[i + 1] === '"') (cell += '"'), (i += 2);
			else if (ch === '"') (quoted = false), i++;
			else (cell += ch), i++;
			continue;
		}
		if (ch === '"' && cell === "") (quoted = true), i++;
		else if (ch === sep) push(), i++;
		else if (ch === "\r" && src[i + 1] === "\n") end(), (i += 2);
		else if (ch === "\n" || ch === "\r") end(), i++;
		else (cell += ch), i++;
	}
	if (rows.length < maxRows && (cell !== "" || row.length)) end();
	return rows;
}

/** A cell as a number: `1,234.5`, `-3`, `4.2e3`, `12%`; null when it is not one. */
export function cellNumber(cell: string): number | null {
	const t = cell.trim().replace(/,(?=\d{3}\b)/g, "").replace(/%$/, "");
	if (!t || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
	const n = Number(t);
	return Number.isFinite(n) ? n : null;
}

/** The file as a table; the first row is the header. `truncated` says the text was only the head of the file. */
export function readTable(text: string, name: string, truncated = false): Table {
	const sep = /\.tsv$/i.test(name) ? "\t" : ",";
	// One row past the header and the limit, to know the file goes on.
	const all = parseDelimited(text, sep, TABLE_MAX_ROWS + 2);
	const head = all[0] ?? [];
	const body = all.slice(1, TABLE_MAX_ROWS + 1);
	const width = Math.max(head.length, ...body.map((r) => r.length));
	const columns = Array.from({ length: width }, (_, i) => head[i]?.trim() || `Column ${i + 1}`);
	const rows = body.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
	const numeric = columns.flatMap((_, c) => {
		const filled = rows.map((r) => r[c]!).filter((v) => v.trim() !== "");
		return filled.length && filled.every((v) => cellNumber(v) !== null) ? [c] : [];
	});
	return { columns, rows, numeric, truncated: truncated || all.length > TABLE_MAX_ROWS + 1 };
}

export interface TableChart {
	/** The x labels: the first column that is not a number (the first column when all are), or the row numbers. */
	x: string[];
	xLabel: string;
	series: { id: string; label: string; values: (number | null)[] }[];
}

/** The numeric columns as line series (at most eight, over at most `limit` rows), or null when there are none. */
export function tableChart(t: Table, limit = 500): TableChart | null {
	// The first column that is not a number names the rows; when every column is one, the first is the x axis.
	const text = t.columns.findIndex((_, i) => !t.numeric.includes(i));
	const label = text >= 0 ? text : t.numeric.length > 1 ? 0 : -1;
	const series = t.numeric.filter((c) => c !== label).slice(0, CHART_MAX_SERIES);
	if (!series.length || !t.rows.length) return null;
	const rows = t.rows.slice(0, limit);
	return {
		x: rows.map((r, i) => (label >= 0 ? r[label]! : String(i + 1))),
		xLabel: label >= 0 ? t.columns[label]! : "Row",
		series: series.map((c) => ({ id: `c${c}`, label: t.columns[c]!, values: rows.map((r) => cellNumber(r[c]!)) })),
	};
}
