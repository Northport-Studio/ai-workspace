import { describe, expect, test } from "bun:test";
import { markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { readViewBlock, viewBlockFence, viewBlockOf } from "./view-block.ts";

describe("view blocks", () => {
	test("a mod view or an entity, never both", () => {
		expect(readViewBlock("view: crm/pipeline")).toMatchObject({ view: "crm/pipeline", entity: "", mode: "live" });
		expect(readViewBlock("entity: chart:abc\nkind: chart\nlabel: Revenue\nmode: snapshot\nat: 2026-12-06T10:00:00.000Z")).toMatchObject({ entity: "chart:abc", mode: "snapshot", label: "Revenue" });
		expect(readViewBlock("view: crm/pipeline\nentity: chart:abc")).toBeNull();
		expect(readViewBlock("label: nothing")).toBeNull();
		expect(readViewBlock("view: crm/pipeline\ncolor: red")).toBeNull();
		expect(readViewBlock("view: crm/pipeline\nmode: snapshot")).toBeNull();
		expect(readViewBlock("entity: chart:abc\nat: yesterday")).toBeNull();
		expect(viewBlockOf({ view: "../../etc" })).toBeNull();
	});

	test("the fence reads back to the same block", () => {
		const block = readViewBlock("entity: chart:abc\nkind: chart\nlabel: Revenue\nmode: snapshot\nat: 2026-12-06T10:00:00.000Z")!;
		expect(readViewBlock(viewBlockFence(block).split("\n").slice(1, -1).join("\n"))).toEqual(block);
	});

	test("Markdown round trip; a fence that does not read stays code", () => {
		const md = "Before\n\n```view\nview: crm/pipeline\n```\n\nAfter\n";
		const doc = markdownToNode(md);
		expect(JSON.stringify(doc.toJSON())).toContain('"viewBlock"');
		expect(nodeToMarkdown(doc)).toContain("```view\nview: crm/pipeline\n```");
		const bad = markdownToNode("```view\nwhat: ever\n```\n");
		expect(JSON.stringify(bad.toJSON())).not.toContain('"viewBlock"');
	});
});
