// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { CommentAnchor, type CommentThread } from "@yard/shared/contract";
import { anchorGroups, anchorKey, anchorLabel, cellAnchor, cellName, columnName, decodeAnchor, encodeAnchor, lineAnchor, parseAnchor, parseCellName, placementOf, pointAnchor, regionAnchor, textAnchor } from "./anchors.ts";

/** Every anchor made here is one the API takes. */
const valid = (a: unknown) => expect(CommentAnchor.safeParse(a).success).toBe(true);

describe("text ranges", () => {
	test("a passage of a doc keeps its positions and a tidy quote", () => {
		const a = textAnchor({ docId: "doc_plan01", from: "AAE=", to: "AAI=", quote: "  Ship the\n bulk  select  " });
		expect(a).toEqual({ kind: "text", doc: "doc", docId: "doc_plan01", from: "AAE=", to: "AAI=", quote: "Ship the bulk select" });
		valid(a);
		expect(textAnchor({ docId: "doc_plan01", quote: "x".repeat(400) })).toMatchObject({ quote: "x".repeat(300) });
	});
	test("lines: turned round when backwards, one line has no end", () => {
		expect(lineAnchor({ path: "src/a.ts", line: 14, endLine: 12 })).toEqual({ kind: "line", path: "src/a.ts", line: 12, endLine: 14, quote: "" });
		expect(lineAnchor({ path: "src/a.ts", line: 3, endLine: 3, quote: "const a" })).toEqual({ kind: "line", path: "src/a.ts", line: 3, quote: "const a" });
		expect(lineAnchor({ path: "a", line: 0 }).kind === "line" && lineAnchor({ path: "a", line: 0 })).toMatchObject({ line: 1 });
		valid(lineAnchor({ path: "src/a.ts", line: 14, endLine: 12 }));
		expect(anchorLabel(lineAnchor({ path: "a", line: 12, endLine: 14 }))).toBe("Lines 12–14");
		expect(anchorLabel(lineAnchor({ path: "a", line: 7 }))).toBe("Line 7");
	});
});

describe("canvas points", () => {
	test("a point is kept as fractions of the surface, clamped", () => {
		const a = pointAnchor({ x: 400, y: 150, width: 1000, height: 600 });
		expect(a).toEqual({ kind: "region", x: 0.4, y: 0.25, w: 0, h: 0 });
		valid(a);
		expect(pointAnchor({ x: -20, y: 9000, width: 100, height: 100 })).toMatchObject({ x: 0, y: 1 });
		expect(pointAnchor({ x: 5, y: 5, width: 0, height: 0 })).toMatchObject({ x: 0, y: 0 });
		expect(pointAnchor({ x: 1, y: 2, width: 3, height: 3, page: 2 })).toMatchObject({ page: 2 });
		expect(anchorLabel(a)).toBe("Point at 40%, 25%");
		expect(placementOf(a)).toBe("pin");
	});
	test("an area dragged backwards is the same area, and stays on the surface", () => {
		const a = regionAnchor({ x: 600, y: 300, w: -200, h: -100, width: 1000, height: 1000 });
		expect(a).toEqual({ kind: "region", x: 0.4, y: 0.2, w: 0.2, h: 0.1 });
		const edge = regionAnchor({ x: 900, y: 0, w: 500, h: 10, width: 1000, height: 1000 });
		expect(edge.kind === "region" && edge.x + edge.w).toBeLessThanOrEqual(1);
		valid(edge);
		expect(anchorLabel(a)).toBe("Area at 40%, 20%");
	});
});

describe("cells", () => {
	test("names: columns past Z, rows from 1", () => {
		expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
		expect(cellName(3, 1)).toBe("B4");
		expect(parseCellName("B4")).toEqual({ row: 3, col: 1 });
		expect(parseCellName("aa10")).toEqual({ row: 9, col: 26 });
		expect(parseCellName("b4:c9")).toEqual({ row: 3, col: 1, rowEnd: 8, colEnd: 2 });
		expect(parseCellName("B0")).toBeNull();
		expect(parseCellName("4B")).toBeNull();
		expect(parseCellName("A1:B2:C3")).toBeNull();
	});
	test("a cell and a range, round the right way, with the sheet", () => {
		const one = cellAnchor({ row: 3, col: 1 });
		expect(one).toEqual({ kind: "cell", row: 3, col: 1 });
		valid(one);
		const range = cellAnchor({ row: 8, col: 2, rowEnd: 3, colEnd: 1, sheet: "Budget" });
		expect(range).toEqual({ kind: "cell", sheet: "Budget", row: 3, col: 1, rowEnd: 8, colEnd: 2 });
		valid(range);
		expect(anchorLabel(one)).toBe("B4");
		expect(anchorLabel(range)).toBe("Budget!B4:C9");
		expect(placementOf(one)).toBe("cell");
		// Round trip from a name.
		expect(cellAnchor(parseCellName("B4:C9")!)).toEqual({ kind: "cell", row: 3, col: 1, rowEnd: 8, colEnd: 2 });
	});
});

describe("reading anchors back", () => {
	test("parse and encode round trip; junk is null", () => {
		const a = cellAnchor({ row: 1, col: 1, sheet: "Q1 / plan" });
		expect(decodeAnchor(encodeAnchor(a))).toEqual(a);
		expect(parseAnchor({ kind: "cell", row: -1, col: 0 })).toBeNull();
		expect(parseAnchor({ kind: "nope" })).toBeNull();
		expect(decodeAnchor("%7Bnot json")).toBeNull();
	});
	test("the object as a whole has no words and no marker", () => {
		expect(anchorLabel({ kind: "object" })).toBeNull();
		expect(placementOf({ kind: "object" })).toBeNull();
	});
	test("threads at one place share a marker, open ones first", () => {
		const thread = (id: string, anchor: CommentAnchor, resolved = false): CommentThread => ({ id, workspaceId: "ws", containerId: null, objectId: "obj", anchor, resolved, resolvedBy: null, createdAt: "", comments: [], sent: null });
		const groups = anchorGroups([
			thread("t1", cellAnchor({ row: 3, col: 1 }), true),
			thread("t2", { kind: "object" }),
			thread("t3", cellAnchor({ row: 3, col: 1 })),
			thread("t4", pointAnchor({ x: 1, y: 1, width: 2, height: 2 }), true),
		]);
		expect(groups.map((g) => [g.key, g.open, g.resolved, g.threads.map((t) => t.id)])).toEqual([
			["cell::3:1", 1, false, ["t3", "t1"]],
			["region:1:0.5:0.5:0:0", 0, true, ["t4"]],
		]);
		expect(anchorKey(lineAnchor({ path: "a.ts", line: 2, endLine: 9 }))).toBe(anchorKey(lineAnchor({ path: "a.ts", line: 2 })));
	});
});
