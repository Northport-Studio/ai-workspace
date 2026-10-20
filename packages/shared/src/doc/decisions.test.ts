import { describe, expect, test } from "bun:test";
import { decisionsAttrs, decisionsInMarkdown, decisionsOf, keepLimits, readDecisions, writeDecisions, type DecisionRow, type LimitRow } from "./decisions.ts";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { docSchema } from "./schema.ts";

const SCALE = "```decisions\nUsers, year one | Under 1,000, 50 at once | you |\nMessages | About 20,000 a day | assumed | From 40 active people\nGrow to | 100k users without a rewrite | open | Asked in the chat\nKubernetes | No, not below 10k concurrent | limit | Cost limit\n```";
const PAGE = `# Build my own Discord\n\n## Scale\n\nHow big it gets.\n\n${SCALE}\n\n## Moderation\n\n\`\`\`decisions\nRoles | Owner, moderator, member | recommended | Discord-style\n\`\`\`\n\n## Empty\n\n\`\`\`decisions\n\`\`\`\n`;

const types = (markdown: string) => {
	const out: string[] = [];
	markdownToNode(markdown).forEach((node) => out.push(node.type.name));
	return out;
};

describe("decisions in a doc", () => {
	test("a decisions fence is a decisions block and survives a round trip unchanged", () => {
		expect(types(PAGE)).toEqual(["heading", "heading", "paragraph", "decisions", "heading", "decisions", "heading", "decisions"]);
		const doc = markdownToNode(PAGE);
		expect(decisionsOf(doc.child(3).attrs)).toEqual([
			{ key: "Users, year one", value: "Under 1,000, 50 at once", state: "you", why: "" },
			{ key: "Messages", value: "About 20,000 a day", state: "assumed", why: "From 40 active people" },
			{ key: "Grow to", value: "100k users without a rewrite", state: "open", why: "Asked in the chat" },
			{ key: "Kubernetes", value: "No, not below 10k concurrent", state: "limit", why: "Cost limit" },
		]);
		expect(decisionsOf(doc.child(7).attrs)).toEqual([]);
		expect(nodeToMarkdown(doc)).toBe(PAGE);
	});

	test("bars and backslashes in a field are escaped, and read back", () => {
		const rows: DecisionRow[] = [
			{ key: "A | B", value: "C:\\temp", state: "you", why: "x \\| y" },
			{ key: "", value: "", state: "open", why: "" },
		];
		const text = writeDecisions(rows);
		expect(text).toBe("A \\| B | C:\\\\temp | you | x \\\\\\| y\n|  | open |");
		expect(readDecisions(text)).toEqual(rows);
		const node = docSchema.nodes.decisions!.create(decisionsAttrs(rows));
		const markdown = nodeToMarkdown(docSchema.nodes.doc!.create(null, [node]));
		expect(markdown).toBe(`\`\`\`decisions\n${text}\n\`\`\`\n`);
		expect(decisionsOf(markdownToNode(markdown).child(0).attrs)).toEqual(rows);
	});

	test("a fence that does not read stays a code block, unchanged", () => {
		for (const body of ["Users | Many | maybe |", "Users | Many", "a | b | you | c | d", "Users | Many | you |\nNot a row at all"]) {
			const markdown = `## Scale\n\n\`\`\`decisions\n${body}\n\`\`\`\n`;
			expect(readDecisions(body)).toBeNull();
			expect(types(markdown)).toEqual(["heading", "codeBlock"]);
			expect(nodeToMarkdown(markdownToNode(markdown))).toBe(markdown);
		}
	});

	test("a table the way agents write one reads as rows, and is written back in the fence's own form", () => {
		const body = [
			"| Key | Value | State | Why |",
			"| --- | :---: | --- | --- |",
			"| Users, year one | Under 1,000 | You | |",
			"| Messages | About 20,000 a day | Assumed | From 40 \\_active\\_ people |",
			"Grow to | 100k users | open",
			"Path | C:\\temp | limit | Kept as written",
		].join("\n");
		const rows = [
			{ key: "Users, year one", value: "Under 1,000", state: "you", why: "" },
			{ key: "Messages", value: "About 20,000 a day", state: "assumed", why: "From 40 _active_ people" },
			{ key: "Grow to", value: "100k users", state: "open", why: "" },
			{ key: "Path", value: "C:\\temp", state: "limit", why: "Kept as written" },
		];
		expect(readDecisions(body)).toEqual(rows as DecisionRow[]);
		const markdown = `## Scale\n\n\`\`\`decisions\n${body}\n\`\`\`\n`;
		expect(types(markdown)).toEqual(["heading", "decisions"]);
		const written = nodeToMarkdown(markdownToNode(markdown));
		expect(written).toBe(`## Scale\n\n\`\`\`decisions\n${writeDecisions(rows as DecisionRow[])}\n\`\`\`\n`);
		expect(nodeToMarkdown(markdownToNode(written))).toBe(written);
		expect(decisionsInMarkdown(markdown)[0]!.rows).toHaveLength(4);
	});

	test("rows someone tampered with are kept as a code block", () => {
		const node = docSchema.nodes.decisions!.create({ rows: "not | a row" });
		const markdown = nodeToMarkdown(docSchema.nodes.doc!.create(null, [node]));
		expect(markdown).toBe("```text\nnot | a row\n```\n");
	});

	test("decisionsInMarkdown finds every fence with the heading above it", () => {
		const found = decisionsInMarkdown(`Before any heading\n\n\`\`\`decisions\nA | B | you |\n\`\`\`\n\n${PAGE}\n\`\`\`md\n## Not a heading\n\`\`\`decisions\nX | Y | you |\n\`\`\`\n\n~~~decisions\nbad\n~~~\n`);
		expect(found.map((f) => [f.section, f.rows.length])).toEqual([
			["", 1],
			["Scale", 4],
			["Moderation", 1],
			["Empty", 0],
		]);
		expect(found[2]!.rows[0]).toEqual({ key: "Roles", value: "Owner, moderator, member", state: "recommended", why: "Discord-style" });
	});
});

describe("keepLimits", () => {
	const kubernetes: LimitRow = { section: "Scale", key: "Kubernetes", value: "No, not below 10k concurrent", state: "limit", why: "Cost limit" };

	test("a page whose Limits are as they were is left as it is", () => {
		expect(keepLimits(PAGE, [kubernetes])).toEqual({ text: PAGE, restored: [] });
	});

	test("a Limit an agent decided or changed is written back; the other rows of its fence stay", () => {
		const crossed = PAGE.replace("Kubernetes | No, not below 10k concurrent | limit | Cost limit", "Kubernetes | Yes, from day one | assumed | Easier to scale");
		const { text, restored } = keepLimits(crossed, [kubernetes]);
		expect(restored).toEqual(["Kubernetes"]);
		expect(text).toBe(PAGE);
	});

	test("a Limit an agent took out comes back in the first fence under its heading, else in a new Limits section", () => {
		const removed = PAGE.replace("\nKubernetes | No, not below 10k concurrent | limit | Cost limit", "");
		expect(keepLimits(removed, [kubernetes])).toEqual({ text: PAGE, restored: ["Kubernetes"] });
		const spend: LimitRow = { section: "Budget", key: "Spend", value: "Under €100 a month", state: "limit", why: "" };
		const { text, restored } = keepLimits(PAGE, [spend]);
		expect(restored).toEqual(["Spend"]);
		expect(decisionsInMarkdown(text).at(-1)).toEqual({ section: "Limits", rows: [{ key: "Spend", value: "Under €100 a month", state: "limit", why: "" }] });
	});

	test("a code fence that only looks like decisions is not touched", () => {
		const page = "## Scale\n\n````md\n```decisions\nKubernetes | Yes | assumed |\n```\n````\n";
		const { text } = keepLimits(page, [kubernetes]);
		expect(text.startsWith(page.trimEnd())).toBe(true);
	});
});
