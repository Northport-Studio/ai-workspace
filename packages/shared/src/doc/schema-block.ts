/**
 * A schema: the tables of a data model (database tables, API payloads, config files), each with its fields. Its
 * Markdown form is a fenced block named `schema`: a table is a heading line, its fields one per line under it:
 *
 *   ```schema
 *   ## users | Who signs in
 *   email | text | unique, not null | Sign-in address
 *   password_hash | text | | Bun.password, argon2id
 *
 *   ## memberships
 *   user_id | uuid | → users
 *   role | owner or staff | not null
 *   ```
 *
 * A table line is `## name` or `## name | note`. A field is `name | type | constraints | note`: the constraints are
 * a comma-separated list (`pk`, `not null`, `→ users`), and the trailing fields may be left out. A `|` inside a field
 * is written `\|`, a backslash `\\`. Blank lines are skipped; a fence with no tables is an empty schema. A fence named
 * `schema` that does not read (a field before the first table, more than four fields) stays a code block, as a
 * `decisions` fence does.
 *
 * Agents write tables the way they know them, so reading also takes: a field as a table row (`| a | b | c |`), a
 * header row (`Field | Type | …`) and a `---` separator row (both skipped), a table line with any number of `#`, and a
 * name in backticks or bold. What is written back is always the form above.
 *
 * Everything here arrives from a file an agent wrote or a document another browser changed: `readSchema` is the one
 * place it is checked.
 */

export interface SchemaField {
	name: string;
	/** Empty when no type is given. */
	type: string;
	/** Comma-separated: `pk, not null, → users`. Empty when there are none. */
	constraints: string;
	note: string;
}

export interface SchemaTable {
	name: string;
	note: string;
	fields: SchemaField[];
}

/** The line a schema fence opens with. */
export const SCHEMA_FENCE = /^[ \t]{0,3}(`{3,})schema[ \t]*$/;

/** Characters Markdown lets a backslash escape. */
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** A line split at its unescaped bars, the escapes undone, each part trimmed. */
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
			out.push(field.trim());
			field = "";
		} else field += c;
	}
	out.push(field.trim());
	return out;
}

/** A table's separator row: `---|---`, `| :--- | ---: |`. */
const SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const TABLE_LINE = /^\s*#{1,6}(?:\s+(.*?))?\s*$/;
const HEADER_NAMES = ["field", "column", "name"];

/** A name as agents dress it: `` `users` ``, `**users**`. */
const bare = (name: string): string => name.replace(/^(`+|\*\*|__)(.+)\1$/, "$2").trim();

/**
 * A field's parts; null when it is not one to four. A line that starts and ends with a bar is a table row and loses
 * its outer bars; one that only starts with a bar is a field with no name (`| text`).
 */
function fieldParts(line: string): string[] | null {
	const parts = fields(line);
	const trimmed = line.trim();
	if (trimmed.startsWith("|") && trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
		parts.shift();
		if (parts.length > 1) parts.pop();
	}
	return parts.length >= 1 && parts.length <= 4 ? parts : null;
}

/** A schema fence's lines (without the fence), read: null when any line is neither a table nor a field of one. */
export function readSchema(text: string): SchemaTable[] | null {
	const tables: SchemaTable[] = [];
	for (const raw of text.split("\n")) {
		if (!raw.trim() || SEPARATOR.test(raw)) continue;
		const heading = TABLE_LINE.exec(raw);
		if (heading) {
			const [name = "", ...rest] = fields(heading[1] ?? "");
			if (rest.length > 1) return null;
			tables.push({ name: bare(name), note: rest[0] ?? "", fields: [] });
			continue;
		}
		const table = tables.at(-1);
		const parts = fieldParts(raw);
		if (!table || !parts) return null;
		const [name = "", type = "", constraints = "", note = ""] = parts;
		if (HEADER_NAMES.includes(name.toLowerCase()) && type.toLowerCase() === "type") continue;
		table.fields.push({ name: bare(name), type, constraints, note });
	}
	return tables;
}

const field = (value: string): string => value.replace(/\s+/g, " ").trim().replace(/[\\|]/g, "\\$&");

/** The lines inside a schema fence (no fence, no trailing new line); tables are set apart by a blank line. */
export function writeSchema(tables: readonly SchemaTable[]): string {
	return tables
		.map((table) => {
			const head = `## ${field(table.name)}${table.note.trim() ? ` | ${field(table.note)}` : ""}`.trimEnd();
			// A field always keeps its name and type, so an empty one is still a line that reads.
			const lines = table.fields.map((f) => {
				const parts = [f.name, f.type, f.constraints, f.note].map(field);
				while (parts.length > 2 && !parts.at(-1)) parts.pop();
				// An empty field between two others is `| |`, not `|  |`.
				return parts
					.map((part) => (part ? ` ${part} ` : " "))
					.join("|")
					.trim();
			});
			return [head, ...lines].join("\n");
		})
		.join("\n\n");
}

/** How tables are kept on a `schemaBlock` node: the fence's lines, as one string. */
export function schemaAttrs(tables: readonly SchemaTable[]): { tables: string } {
	return { tables: writeSchema(tables) };
}

/** The tables a `schemaBlock` node holds, checked as a fence is; null when they do not read. */
export function schemaOf(attrs: Record<string, unknown>): SchemaTable[] | null {
	return typeof attrs.tables === "string" ? readSchema(attrs.tables) : null;
}

/** The Markdown form of a schema. */
export function schemaFence(tables: readonly SchemaTable[]): string {
	const body = writeSchema(tables);
	return `\`\`\`schema\n${body ? `${body}\n` : ""}\`\`\``;
}

/** What a constraint is drawn as: a key, a reference to another table, or anything else. */
export type ConstraintKind = "key" | "ref" | "plain";

/** A field's constraints, one tag each, in the order written. */
export function constraintTags(constraints: string): { text: string; kind: ConstraintKind }[] {
	return constraints
		.split(",")
		.map((text) => text.trim())
		.filter(Boolean)
		.map((text) => ({ text, kind: /^(pk|primary key)$/i.test(text) ? "key" : /^(→|->|fk\b|references\b|ref\b)/i.test(text) ? "ref" : "plain" }));
}

/*
 * How a schema is shown folded (in a doc and in a chat message alike): each table shows its first few fields and a
 * "Show all" to open it. Folding is a view of the schema only, never saved: every schema starts folded.
 */

/** The fields a folded table shows. */
export const SCHEMA_FOLDED_ROWS = 3;
/** A schema of one table with at most this many fields is shown in full. */
const SMALL_SCHEMA_FIELDS = 6;
/** A table with at most this many fields is shown in full: folding it would hide one row or none. */
const SMALL_TABLE_FIELDS = SCHEMA_FOLDED_ROWS + 1;

/** Whether a schema folds at all: not when it is a single table of at most six fields. */
export function schemaFolds(tables: readonly SchemaTable[]): boolean {
	return !(tables.length <= 1 && (tables[0]?.fields.length ?? 0) <= SMALL_SCHEMA_FIELDS);
}

/** Whether a table of `tables` hides fields while it is folded. */
export function tableFolds(tables: readonly SchemaTable[], table: SchemaTable): boolean {
	return table.fields.length > SMALL_TABLE_FIELDS && schemaFolds(tables);
}
