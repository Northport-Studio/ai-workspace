import { describe, expect, test } from "bun:test";
import { keepFolds, parseOutline, treeNodes } from "./index.ts";

const flat = (text: string, name?: string) => treeNodes(parseOutline(text, name).nodes).map(({ node, depth }) => [depth, node.id, node.title, node.link ?? null]);

describe("outlines become tree nodes", () => {
	test("Markdown: the first # is the title; headings and nested lists are branches; references and paths are links", () => {
		const text = [
			"# Launch plan",
			"",
			"Some prose that is not a node.",
			"",
			"## Design",
			"- Tokens in `packages/shared/ui/tokens.css`",
			"  - Colours",
			"- See [[block:blk_abc123]](the brief)",
			"## Build",
			"1. API: [spec](spec.md)",
			"2. Web",
			"   - [ ] Canvas",
			"## Ship [[sheet:sht_0123456789abcdefghjkmnpqrs]](Release sheet)",
			"```",
			"- not a node",
			"```",
		].join("\n");
		expect(parseOutline(text).title).toBe("Launch plan");
		expect(flat(text)).toEqual([
			[0, "n1", "Design", null],
			[1, "n1-1", "Tokens in packages/shared/ui/tokens.css", { path: "packages/shared/ui/tokens.css" }],
			[2, "n1-1-1", "Colours", null],
			[1, "n1-2", "See the brief", { block: "blk_abc123" }],
			[0, "n2", "Build", null],
			[1, "n2-1", "API: spec", { path: "spec.md" }],
			[1, "n2-2", "Web", null],
			[2, "n2-2-1", "Canvas", null],
			[0, "n3", "Ship Release sheet", { sheet: "sht_0123456789abcdefghjkmnpqrs" }],
		]);
	});

	test("a plain nested list without headings", () => {
		expect(flat("- a\n  - b\n    - c\n- d\n")).toEqual([
			[0, "n1", "a", null],
			[1, "n1-1", "b", null],
			[2, "n1-1-1", "c", null],
			[0, "n2", "d", null],
		]);
	});

	test("JSON: an object with nodes, or a list; links as objects or strings; nothing outside the canvas", () => {
		const json = JSON.stringify({ title: "Map", nodes: [{ title: "API", color: "green", collapsed: true, children: [{ title: "Routes", link: "apps/api/src/v1" }] }, { title: "Brief", link: { block: "blk_x" } }, { title: "Escape", link: "../../etc/passwd" }] });
		const outline = parseOutline(json, "map.json");
		expect(outline.title).toBe("Map");
		expect(outline.nodes[0]).toMatchObject({ title: "API", color: "green", collapsed: true, children: [{ title: "Routes", link: { path: "apps/api/src/v1" } }] });
		expect(outline.nodes[1]!.link).toEqual({ block: "blk_x" });
		expect(outline.nodes[2]!.link).toBeUndefined();
		expect(() => parseOutline("{ nope", "x.json")).toThrow();
	});

	test("made again from an edited outline, what was folded stays folded", () => {
		const before = parseOutline("- a\n  - b\n- c\n  - d\n").nodes;
		before[1] = { ...before[1]!, collapsed: true };
		const next = keepFolds(before, parseOutline("- a\n  - b\n  - b2\n- c\n  - d\n").nodes);
		expect(next.map((n) => [n.title, !!n.collapsed])).toEqual([
			["a", false],
			["c", true],
		]);
	});
});
