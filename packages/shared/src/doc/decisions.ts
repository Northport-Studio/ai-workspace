/**
 * Decisions: what has been settled about a goal, one row each, with who settled it and why. Its Markdown form is a
 * fenced block named `decisions`, one row per line:
 *
 *   ```decisions
 *   Users, year one | Under 1,000, 50 at once | you |
 *   Messages | About 20,000 a day | assumed | From 40 active people
 *   ```
 *
 * A row is `key | value | state | why`: four fields, the why may be empty (the line then ends in ` |`). A `|` inside
 * a field is written `\|`, a backslash `\\`. The state is one of `DECISION_STATES`. Blank lines are skipped; a fence
 * with no rows is an empty table. A fence named `decisions` that does not read stays a code block, as a `cards` fence
 * does.
 *
 * Agents write tables the way they know them, so reading also takes: a row as a table row (`| a | b | you | c |`), a
 * header row (`Key | Value | State | Why`) and a `---` separator row (both skipped), a row with no why at all, the
 * state in any case, and Markdown's other backslash escapes (`\_` reads `_`; a backslash before anything else is
 * kept). What is written back is always the form above.
 *
 * Everything here arrives from a file an agent wrote or a document another browser changed: `readDecisions` is the
 * one place it is checked.
 */

/** Who settled a row: the person, the agent's recommendation, the agent's assumption, nobody yet, or a hard limit. */
export const DECISION_STATES = ["you", "recommended", "assumed", "open", "limit"] as const;
export type DecisionState = (typeof DECISION_STATES)[number];

export const DECISION_STATE_LABEL: Record<DecisionState, string> = { you: "You", recommended: "Recommended", assumed: "Assumed", open: "Open", limit: "Limit" };

export interface DecisionRow {
	key: string;
	value: string;
	state: DecisionState;
	/** Empty when there is no reason given. */
	why: string;
}

/** The line a decisions fence opens with. */
export const DECISIONS_FENCE = /^[ \t]{0,3}(`{3,})decisions[ \t]*$/;

export const isDecisionState = (value: unknown): value is DecisionState => typeof value === "string" && (DECISION_STATES as readonly string[]).includes(value);

/** Characters Markdown lets a backslash escape. */
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** A row's line split at its unescaped bars, the escapes undone. */
function fields(line: string): string[] {
	const out: string[] = [];
	let field = "";
	for (let i = 0; i < line.length; i++) {
		const c = line[i]!;
		const next = line[i + 1];
		if (c === "\\" && next !== undefined && ESCAPABLE.test(next)) {
			field += next;
			i++;
		} else if (c === "|") {
			out.push(field);
			field = "";
		} else field += c;
	}
	out.push(field);
	return out;
}

/** A table's separator row: `---|---`, `| :--- | ---: |`. */
const SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** A row's fields: a table row's outer bars dropped, a missing why added; null when it is not four. */
function rowFields(line: string): string[] | null {
	const parts = fields(line).map((part) => part.trim());
	if (parts.length > 4 && line.trimStart().startsWith("|") && parts[0] === "") parts.shift();
	if (parts.length > 4 && parts.at(-1) === "") parts.pop();
	if (parts.length === 3) parts.push("");
	return parts.length === 4 ? parts : null;
}

const isHeader = ([key, value, state, why]: string[]) => key!.toLowerCase() === "key" && value!.toLowerCase() === "value" && state!.toLowerCase() === "state" && ["why", ""].includes(why!.toLowerCase());

/** A decisions fence's lines (without the fence), read: null when any line is not a row. */
export function readDecisions(text: string): DecisionRow[] | null {
	const rows: DecisionRow[] = [];
	for (const raw of text.split("\n")) {
		if (!raw.trim() || SEPARATOR.test(raw)) continue;
		const parts = rowFields(raw);
		if (!parts) return null;
		if (isHeader(parts)) continue;
		const [key, value, written, why] = parts as [string, string, string, string];
		const state = written.toLowerCase();
		if (!isDecisionState(state)) return null;
		rows.push({ key, value, state, why });
	}
	return rows;
}

const field = (value: string): string => value.replace(/\s+/g, " ").trim().replace(/[\\|]/g, "\\$&");

/** The lines inside a decisions fence, one per row (no fence, no trailing new line). */
export function writeDecisions(rows: readonly DecisionRow[]): string {
	return rows.map((row) => `${field(row.key)} | ${field(row.value)} | ${row.state} | ${field(row.why)}`.trim()).join("\n");
}

/** How rows are kept on a `decisions` node: the fence's lines, as one string. */
export function decisionsAttrs(rows: readonly DecisionRow[]): { rows: string } {
	return { rows: writeDecisions(rows) };
}

/** The rows a `decisions` node holds, checked as a fence is; null when they do not read. */
export function decisionsOf(attrs: Record<string, unknown>): DecisionRow[] | null {
	return typeof attrs.rows === "string" ? readDecisions(attrs.rows) : null;
}

/** The Markdown form of a table of decisions. */
export function decisionsFence(rows: readonly DecisionRow[]): string {
	const body = writeDecisions(rows);
	return `\`\`\`decisions\n${body ? `${body}\n` : ""}\`\`\``;
}

const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^[ \t]{0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/**
 * Every decisions fence of a page that reads, with the heading above it ("" before the first heading). Code fences
 * are skipped, so a heading or a fence inside one does not count.
 */
export function decisionsInMarkdown(markdown: string): { section: string; rows: DecisionRow[] }[] {
	const out: { section: string; rows: DecisionRow[] }[] = [];
	let section = "";
	let open: { marker: string; decisions: boolean; lines: string[] } | null = null;
	for (const line of markdown.split("\n")) {
		if (open) {
			const close = FENCE.exec(line);
			if (close && close[1]![0] === open.marker[0] && close[1]!.length >= open.marker.length && !close[2]!.trim()) {
				const rows = open.decisions ? readDecisions(open.lines.join("\n")) : null;
				if (rows) out.push({ section, rows });
				open = null;
			} else open.lines.push(line);
			continue;
		}
		const fence = FENCE.exec(line);
		// A backtick fence's info cannot hold a backtick.
		if (fence && !(fence[1]![0] === "`" && fence[2]!.includes("`"))) {
			open = { marker: fence[1]!, decisions: fence[1]![0] === "`" && fence[2]!.trim() === "decisions", lines: [] };
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) section = (heading[1] ?? "").trim();
	}
	return out;
}

/** A Limit row as a page had it: the heading it was under, and the row. */
export interface LimitRow extends DecisionRow {
	section: string;
}

const sameKey = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Puts a page's Limits back as they were: a Limit is the person's, and an agent never changes or removes one. Every
 * row of `before` is looked up by its key under the same heading; one whose value, state or why changed is written back,
 * and one that is gone is added again to the first decisions fence under its heading (else under "Limits", else in a
 * new "## Limits" section at the end). Fences nothing changed in keep their text. `restored` names the keys put back.
 */
export function keepLimits(markdown: string, before: readonly LimitRow[]): { text: string; restored: string[] } {
	if (!before.length) return { text: markdown, restored: [] };
	const found = new Set<LimitRow>();
	const changed = new Set<LimitRow>();
	const out: string[] = [];
	// Where the closing line of each heading's first decisions fence is in `out`: a missing Limit goes in before it.
	const firstFence = new Map<string, number>();
	let section = "";
	let open: { opening: string; marker: string; decisions: boolean; lines: string[] } | null = null;
	for (const line of markdown.split("\n")) {
		if (open) {
			const close = FENCE.exec(line);
			if (close && close[1]![0] === open.marker[0] && close[1]!.length >= open.marker.length && !close[2]!.trim()) {
				const rows = open.decisions ? readDecisions(open.lines.join("\n")) : null;
				let body = open.lines;
				if (rows) {
					let touched = false;
					const next = rows.map((row) => {
						const limit = before.find((l) => l.section === section && sameKey(l.key, row.key));
						if (!limit) return row;
						found.add(limit);
						if (row.value === limit.value && row.state === "limit" && row.why === limit.why) return row;
						changed.add(limit);
						touched = true;
						return { key: limit.key, value: limit.value, state: "limit" as const, why: limit.why };
					});
					if (touched) body = writeDecisions(next).split("\n").filter(Boolean);
				}
				out.push(open.opening, ...body);
				if (rows && !firstFence.has(section)) firstFence.set(section, out.length);
				out.push(line);
				open = null;
			} else open.lines.push(line);
			continue;
		}
		const fence = FENCE.exec(line);
		if (fence && !(fence[1]![0] === "`" && fence[2]!.includes("`"))) {
			open = { opening: line, marker: fence[1]!, decisions: fence[1]![0] === "`" && fence[2]!.trim() === "decisions", lines: [] };
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) section = (heading[1] ?? "").trim();
		out.push(line);
	}
	if (open) out.push(open.opening, ...open.lines);
	const row = (l: LimitRow): DecisionRow => ({ key: l.key, value: l.value, state: "limit", why: l.why });
	const inserts = new Map<number, DecisionRow[]>();
	const appended: LimitRow[] = [];
	for (const limit of before.filter((l) => !found.has(l))) {
		const at = firstFence.get(limit.section) ?? firstFence.get("Limits");
		if (at === undefined) appended.push(limit);
		else inserts.set(at, [...(inserts.get(at) ?? []), row(limit)]);
	}
	// From the end, so the positions before stay right.
	for (const at of [...inserts.keys()].sort((a, b) => b - a)) out.splice(at, 0, ...writeDecisions(inserts.get(at)!).split("\n"));
	let text = out.join("\n");
	if (appended.length) text = `${text.replace(/\n*$/, "")}\n\n## Limits\n\n${decisionsFence(appended.map(row))}\n`;
	return { text, restored: before.filter((l) => changed.has(l) || !found.has(l)).map((l) => l.key) };
}
