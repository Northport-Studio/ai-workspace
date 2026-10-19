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
 * a field is written `\|`, a backslash `\\`; any other backslash makes the fence not read. The state is one of
 * `DECISION_STATES`, in lower case. Blank lines are skipped; a fence with no rows is an empty table. A fence named
 * `decisions` that does not read this way stays a code block, as a `cards` fence does.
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

/** A row's line split at its unescaped bars, the escapes undone; null when a backslash escapes anything else. */
function fields(line: string): string[] | null {
	const out: string[] = [];
	let field = "";
	for (let i = 0; i < line.length; i++) {
		const c = line[i]!;
		if (c === "\\") {
			const next = line[i + 1];
			if (next !== "|" && next !== "\\") return null;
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

/** A decisions fence's lines (without the fence), read: null when any line is not a row. */
export function readDecisions(text: string): DecisionRow[] | null {
	const rows: DecisionRow[] = [];
	for (const raw of text.split("\n")) {
		if (!raw.trim()) continue;
		const parts = fields(raw);
		if (!parts || parts.length !== 4) return null;
		const [key, value, state, why] = parts.map((part) => part.trim()) as [string, string, string, string];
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
