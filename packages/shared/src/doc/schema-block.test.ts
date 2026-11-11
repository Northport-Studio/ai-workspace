import { describe, expect, test } from "bun:test";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { docSchema } from "./schema.ts";
import { constraintTags, readSchema, SCHEMA_FOLDED_ROWS, schemaAttrs, schemaFolds, schemaOf, tableFolds, writeSchema, type SchemaTable } from "./schema-block.ts";

const SCHEMA = "```schema\n## users | Who signs in\nemail | text | unique, not null | Sign-in address\npassword_hash | text | | Bun.password, argon2id\nlocale | text\n\n## memberships\nuser_id | uuid | → users\nrole | owner or staff | not null\n```";
const PAGE = `# Salons\n\n## Data model\n\nEvery tenant table has a salon_id.\n\n${SCHEMA}\n\n## Empty\n\n\`\`\`schema\n\`\`\`\n`;

const types = (markdown: string) => {
	const out: string[] = [];
	markdownToNode(markdown).forEach((node) => out.push(node.type.name));
	return out;
};

describe("a schema in a doc", () => {
	test("a schema fence is a schema block and survives a round trip unchanged", () => {
		expect(types(PAGE)).toEqual(["heading", "heading", "paragraph", "schemaBlock", "heading", "schemaBlock"]);
		const doc = markdownToNode(PAGE);
		expect(schemaOf(doc.child(3).attrs)).toEqual([
			{
				name: "users",
				note: "Who signs in",
				fields: [
					{ name: "email", type: "text", constraints: "unique, not null", note: "Sign-in address" },
					{ name: "password_hash", type: "text", constraints: "", note: "Bun.password, argon2id" },
					{ name: "locale", type: "text", constraints: "", note: "" },
				],
			},
			{
				name: "memberships",
				note: "",
				fields: [
					{ name: "user_id", type: "uuid", constraints: "→ users", note: "" },
					{ name: "role", type: "owner or staff", constraints: "not null", note: "" },
				],
			},
		]);
		expect(schemaOf(doc.child(5).attrs)).toEqual([]);
		expect(nodeToMarkdown(doc)).toBe(PAGE);
	});

	test("empty fields, bars and backslashes are written so they read back", () => {
		const tables: SchemaTable[] = [
			{
				name: "a | b",
				note: "",
				fields: [
					{ name: "", type: "", constraints: "", note: "" },
					{ name: "", type: "text", constraints: "", note: "" },
					{ name: "x", type: "", constraints: "", note: "" },
					{ name: "path", type: "C:\\temp", constraints: "", note: "one | two" },
				],
			},
			{ name: "", note: "", fields: [] },
		];
		const text = writeSchema(tables);
		expect(text).toBe("## a \\| b\n|\n| text\nx |\npath | C:\\\\temp | | one \\| two\n\n##");
		expect(readSchema(text)).toEqual(tables);
		const node = docSchema.nodes.schemaBlock!.create(schemaAttrs(tables));
		const markdown = nodeToMarkdown(docSchema.nodes.doc!.create(null, [node]));
		expect(schemaOf(markdownToNode(markdown).child(0).attrs)).toEqual(tables);
	});

	test("tables written the way agents write them read too", () => {
		const loose = "### `users`\n| Field | Type | Constraints | Note |\n| --- | --- | --- | --- |\n| email | text | unique | |\n| **name** | text | | |\n# salons | One per business\nid | uuid | pk";
		expect(readSchema(loose)).toEqual([
			{
				name: "users",
				note: "",
				fields: [
					{ name: "email", type: "text", constraints: "unique", note: "" },
					{ name: "name", type: "text", constraints: "", note: "" },
				],
			},
			{ name: "salons", note: "One per business", fields: [{ name: "id", type: "uuid", constraints: "pk", note: "" }] },
		]);
	});

	test("a fence that is not a schema stays a code block, and its text is kept", () => {
		for (const body of ["model User {\n  id Int @id\n}", "## users\na | b | c | d | e", "id | uuid\n## users", "## a | b | c"]) {
			const markdown = `\`\`\`schema\n${body}\n\`\`\`\n`;
			expect(readSchema(body)).toBeNull();
			expect(types(markdown)).toEqual(["codeBlock"]);
			expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		}
	});

	test("tables someone tampered with are written back as a code block of their lines", () => {
		const node = docSchema.nodes.schemaBlock!.create({ tables: "id | uuid" });
		expect(nodeToMarkdown(docSchema.nodes.doc!.create(null, [node]))).toBe("```text\nid | uuid\n```\n");
	});

	test("constraints are tagged as keys, references or plain", () => {
		expect(constraintTags("pk, not null, → salons, references users(id), unique,")).toEqual([
			{ text: "pk", kind: "key" },
			{ text: "not null", kind: "plain" },
			{ text: "→ salons", kind: "ref" },
			{ text: "references users(id)", kind: "ref" },
			{ text: "unique", kind: "plain" },
		]);
	});
});

describe("a folded schema", () => {
	const table = (name: string, count: number): SchemaTable => ({ name, note: "", fields: Array.from({ length: count }, (_, i) => ({ name: `f${i}`, type: "text", constraints: "", note: "" })) });

	test("a single table of at most six fields is shown in full", () => {
		expect(schemaFolds([])).toBe(false);
		expect(schemaFolds([table("a", 1)])).toBe(false);
		expect(schemaFolds([table("a", 6)])).toBe(false);
		expect(tableFolds([table("a", 6)], table("a", 6))).toBe(false);
		expect(schemaFolds([table("a", 7)])).toBe(true);
		expect(tableFolds([table("a", 7)], table("a", 7))).toBe(true);
	});

	test("in a schema of several tables only tables of more than four fields fold", () => {
		const tables = [table("a", 4), table("b", 5), table("c", 2)];
		expect(schemaFolds(tables)).toBe(true);
		expect(tables.map((t) => tableFolds(tables, t))).toEqual([false, true, false]);
		expect(SCHEMA_FOLDED_ROWS).toBe(3);
	});
});
