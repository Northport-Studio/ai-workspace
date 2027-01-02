/**
 * Where a comment is on an object (F50), both ways: the anchors a surface makes (a passage or lines of text, a point
 * on a canvas or a picture, a cell of a table) and what a thread's anchor reads as — its words ("Lines 12–14", "B4"),
 * its marker (`CommentAnchor`'s placement) and a key that groups the threads at one place under one marker. Pure.
 */
import { CommentAnchor as AnchorSchema, type CommentAnchor, type CommentThread } from "@yard/shared/contract";
import type { CommentAnchorPlacement } from "@yard/shared/ui";

const MAX_QUOTE = 300;
const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
/** Four decimals: a point keeps its place on a 10 000 px surface and the key stays short. */
const round = (n: number) => Math.round(clamp01(n) * 10_000) / 10_000;
const quoteOf = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE);

/** A passage of a workspace doc: `from`/`to` are the editor's relative positions (base64), `quote` the passage as it reads. */
export function textAnchor(input: { docId: string; from?: string; to?: string; quote: string }): CommentAnchor {
	return { kind: "text", doc: "doc", docId: input.docId, ...(input.from ? { from: input.from } : {}), ...(input.to ? { to: input.to } : {}), quote: quoteOf(input.quote) };
}

/** Lines of a file, 1-based; a range written backwards is turned round, one line has no `endLine`. */
export function lineAnchor(input: { path: string; line: number; endLine?: number; quote?: string }): CommentAnchor {
	const a = Math.max(1, Math.floor(input.line));
	const b = input.endLine === undefined ? a : Math.max(1, Math.floor(input.endLine));
	const [line, end] = a <= b ? [a, b] : [b, a];
	return { kind: "line", path: input.path, line, ...(end !== line ? { endLine: end } : {}), quote: quoteOf(input.quote ?? "") };
}

/**
 * A point on a canvas or a picture, from where it was pressed: `x`/`y` in the surface's own px (after its pan and
 * zoom), `width`/`height` its size. Kept as fractions, so it stays put when the surface is drawn at another size.
 */
export function pointAnchor(input: { x: number; y: number; width: number; height: number; page?: number }): CommentAnchor {
	const fx = input.width > 0 ? input.x / input.width : 0;
	const fy = input.height > 0 ? input.y / input.height : 0;
	return { kind: "region", x: round(fx), y: round(fy), w: 0, h: 0, ...(input.page ? { page: input.page } : {}) };
}

/** A rectangle dragged out on a surface, as fractions; a point when it has no size. */
export function regionAnchor(input: { x: number; y: number; w: number; h: number; width: number; height: number; page?: number }): CommentAnchor {
	const x0 = Math.min(input.x, input.x + input.w);
	const y0 = Math.min(input.y, input.y + input.h);
	const fx = input.width > 0 ? x0 / input.width : 0;
	const fy = input.height > 0 ? y0 / input.height : 0;
	const fw = input.width > 0 ? Math.abs(input.w) / input.width : 0;
	const fh = input.height > 0 ? Math.abs(input.h) / input.height : 0;
	return { kind: "region", x: round(fx), y: round(fy), w: round(Math.min(fw, 1 - round(fx))), h: round(Math.min(fh, 1 - round(fy))), ...(input.page ? { page: input.page } : {}) };
}

/** A cell, or a range of cells, of a table or sheet (0-based); a range written backwards is turned round. */
export function cellAnchor(input: { row: number; col: number; rowEnd?: number; colEnd?: number; sheet?: string }): CommentAnchor {
	const r = [Math.max(0, Math.floor(input.row)), Math.max(0, Math.floor(input.rowEnd ?? input.row))].sort((a, b) => a - b) as [number, number];
	const c = [Math.max(0, Math.floor(input.col)), Math.max(0, Math.floor(input.colEnd ?? input.col))].sort((a, b) => a - b) as [number, number];
	return { kind: "cell", ...(input.sheet ? { sheet: input.sheet } : {}), row: r[0], col: c[0], ...(r[1] !== r[0] ? { rowEnd: r[1] } : {}), ...(c[1] !== c[0] ? { colEnd: c[1] } : {}) };
}

/** A column's letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(col: number): string {
	let n = Math.max(0, Math.floor(col)) + 1;
	let out = "";
	while (n > 0) {
		const rem = (n - 1) % 26;
		out = String.fromCharCode(65 + rem) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

/** A cell's name: row 3, column 1 → "B4". */
export const cellName = (row: number, col: number): string => `${columnName(col)}${Math.max(0, Math.floor(row)) + 1}`;

/** "B4" → { row: 3, col: 1 }; "b4:c9" reads the first cell and the last; null for anything else. */
export function parseCellName(text: string): { row: number; col: number; rowEnd?: number; colEnd?: number } | null {
	const one = (s: string) => {
		const m = /^([A-Za-z]{1,4})([1-9]\d{0,7})$/.exec(s.trim());
		if (!m) return null;
		let col = 0;
		for (const ch of m[1]!.toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
		return { row: Number(m[2]) - 1, col: col - 1 };
	};
	const [a, b, ...rest] = text.split(":");
	if (rest.length) return null;
	const first = one(a ?? "");
	if (!first) return null;
	if (b === undefined) return first;
	const last = one(b);
	return last ? { ...first, rowEnd: last.row, colEnd: last.col } : null;
}

/** An anchor read from anywhere (a URL, a stored draft): the contract's, or null. */
export function parseAnchor(value: unknown): CommentAnchor | null {
	const parsed = AnchorSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}

/** A thread's anchor in a URL's hash or a data attribute, and back (`decodeAnchor`). */
export const encodeAnchor = (anchor: CommentAnchor): string => encodeURIComponent(JSON.stringify(anchor));
export function decodeAnchor(text: string): CommentAnchor | null {
	try {
		return parseAnchor(JSON.parse(decodeURIComponent(text)));
	} catch {
		return null;
	}
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Where in the object a thread is, in words; null for the object as a whole. */
export function anchorLabel(anchor: CommentAnchor): string | null {
	switch (anchor.kind) {
		case "object":
			return null;
		case "line":
			return anchor.endLine && anchor.endLine !== anchor.line ? `Lines ${anchor.line}–${anchor.endLine}` : `Line ${anchor.line}`;
		case "diff":
			return `${anchor.path}, line ${anchor.line}`;
		case "text":
			return anchor.quote ? `“${anchor.quote.length > 60 ? `${anchor.quote.slice(0, 59)}…` : anchor.quote}”` : "A passage";
		case "region":
			return `${anchor.w === 0 && anchor.h === 0 ? "Point" : "Area"} at ${pct(anchor.x)}, ${pct(anchor.y)}${anchor.page ? ` on page ${anchor.page}` : ""}`;
		case "frame":
			return anchor.x === undefined ? `Screen ${anchor.frameId}` : `Screen ${anchor.frameId}, ${anchor.w && anchor.h ? "area " : ""}at ${pct(anchor.x)}, ${pct(anchor.y ?? 0)}`;
		case "cell": {
			const first = cellName(anchor.row, anchor.col);
			const range = anchor.rowEnd !== undefined || anchor.colEnd !== undefined ? `${first}:${cellName(anchor.rowEnd ?? anchor.row, anchor.colEnd ?? anchor.col)}` : first;
			return anchor.sheet ? `${anchor.sheet}!${range}` : range;
		}
		case "time": {
			const t = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
			return anchor.end !== undefined ? `${t(anchor.at)}–${t(anchor.end)}` : `At ${t(anchor.at)}`;
		}
		case "block":
			return "A block";
		case "entity":
			return null;
	}
}

/** The marker a thread draws on its object: in a text's margin, a pin on a surface, a cell's corner; null: no marker. */
export function placementOf(anchor: CommentAnchor): CommentAnchorPlacement | null {
	switch (anchor.kind) {
		case "line":
		case "text":
		case "diff":
			return "gutter";
		case "region":
		case "frame":
			return "pin";
		case "cell":
			return "cell";
		default:
			return null;
	}
}

/** One key per place: the threads with the same key share one marker. */
export function anchorKey(anchor: CommentAnchor): string {
	switch (anchor.kind) {
		case "line":
			return `line:${anchor.path}:${anchor.line}`;
		case "text":
			return `text:${anchor.docId ?? anchor.blockId ?? anchor.doc}:${anchor.from ?? anchor.quote}`;
		case "region":
			return `region:${anchor.page ?? 1}:${anchor.x}:${anchor.y}:${anchor.w}:${anchor.h}`;
		case "frame":
			return `frame:${anchor.frameId}:${anchor.x ?? ""}:${anchor.y ?? ""}${anchor.w && anchor.h ? `:${anchor.w}:${anchor.h}` : ""}`;
		case "cell":
			return `cell:${anchor.sheet ?? ""}:${anchor.row}:${anchor.col}`;
		case "diff":
			return `diff:${anchor.repo}:${anchor.path}:${anchor.side}:${anchor.line}`;
		case "time":
			return `time:${anchor.at}`;
		case "block":
			return `block:${anchor.blockId}`;
		case "entity":
			return `entity:${anchor.ref}`;
		case "object":
			return "object";
	}
}

/** One marker: the threads at one place, open ones first. */
export interface AnchorGroup {
	key: string;
	anchor: CommentAnchor;
	placement: CommentAnchorPlacement;
	label: string;
	threads: CommentThread[];
	/** Open threads here; the marker shows these. */
	open: number;
	/** Every thread here is resolved. */
	resolved: boolean;
}

/** The markers an object's threads draw, in the order they are first met; threads on the whole object draw none. */
export function anchorGroups(threads: readonly CommentThread[]): AnchorGroup[] {
	const groups = new Map<string, AnchorGroup>();
	for (const thread of threads) {
		const placement = placementOf(thread.anchor);
		if (!placement) continue;
		const key = anchorKey(thread.anchor);
		const group = groups.get(key) ?? { key, anchor: thread.anchor, placement, label: anchorLabel(thread.anchor) ?? "", threads: [], open: 0, resolved: true };
		group.threads.push(thread);
		if (!thread.resolved) {
			group.open++;
			group.resolved = false;
		}
		groups.set(key, group);
	}
	for (const g of groups.values()) g.threads.sort((a, b) => Number(a.resolved) - Number(b.resolved));
	return [...groups.values()];
}
