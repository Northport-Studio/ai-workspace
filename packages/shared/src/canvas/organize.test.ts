import { describe, expect, test } from "bun:test";
import { boxGap, islandsOf, organize, organizeSummary, TREE_GAP, treeLayout, type OrganizeItem, type OrganizedRect, type TreeNode } from "./organize.ts";

const item = (id: string, type: OrganizeItem["type"], x: number, y: number, w = 200, h = 100, extra: Partial<OrganizeItem> = {}): OrganizeItem => ({ id, type, x, y, w, h, ...extra });

const overlap = (a: OrganizedRect, b: OrganizedRect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
function noOverlaps(rects: OrganizedRect[]) {
	for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (overlap(rects[i]!, rects[j]!)) throw new Error(`${rects[i]!.id} overlaps ${rects[j]!.id}`);
}
const at = (plan: { after: OrganizedRect[] }, id: string) => plan.after.find((rect) => rect.id === id)!;

/** A scattered canvas: notes, images, a repo with two excerpts, a link, a group, all over the place. */
const scattered: OrganizeItem[] = [
	item("n1", "note", 900, 40, 280, 160),
	item("i1", "image", 100, 500, 230, 180),
	item("n2", "note", 40, 120, 280, 90),
	item("r1", "repo", 600, 700, 280, 140),
	item("c1", "code", 1500, 80, 290, 220, { repoBlockId: "r1" }),
	item("l1", "link", 300, 300, 240, 128),
	item("n3", "note", 1300, 600, 280, 240),
	item("g1", "context", 1000, 400, 300, 220),
	item("c2", "code", 50, 900, 290, 120, { repoBlockId: "r1" }),
	item("i2", "image", 700, 300, 230, 150),
];

describe("organize by type", () => {
	test("one section per kind from the top-left of the content, nothing overlapping, measured heights kept", () => {
		const plan = organize(scattered, { mode: "type" });
		expect(plan.total).toBe(10);
		noOverlaps(plan.after);
		// Starts where the content started.
		expect(Math.min(...plan.after.map((r) => r.x))).toBe(40);
		expect(Math.min(...plan.after.map((r) => r.y))).toBe(40);
		// Heights and widths are never changed, only places.
		for (const rect of plan.after) {
			const was = scattered.find((i) => i.id === rect.id)!;
			expect([rect.w, rect.h]).toEqual([was.w, was.h]);
		}
		// Notes form their own section, apart from images: every note is left of (or above) every image.
		const notes = plan.after.filter((r) => r.kind === "note");
		const images = plan.after.filter((r) => r.kind === "image");
		const notesRight = Math.max(...notes.map((r) => r.x + r.w));
		const notesBottom = Math.max(...notes.map((r) => r.y + r.h));
		for (const image of images) expect(image.x >= notesRight || image.y >= notesBottom).toBe(true);
		// Notes come first, in reading order (n1 is highest on the canvas, then n2).
		expect(at(plan, "n1")).toMatchObject({ x: 40, y: 40 });
	});

	test("code excerpts sit in a column right beside their repo block", () => {
		const plan = organize(scattered, { mode: "type" });
		const repo = at(plan, "r1");
		const [c1, c2] = [at(plan, "c1"), at(plan, "c2")];
		expect(c1.x).toBe(repo.x + repo.w + 24);
		expect(c2.x).toBe(c1.x);
		expect(c1.y).toBe(repo.y);
		expect(c2.y).toBe(c1.y + c1.h + 24);
	});

	test("an already organized canvas does not move again", () => {
		const first = organize(scattered, { mode: "type" });
		const again = organize(
			first.after.map((rect) => ({ ...scattered.find((i) => i.id === rect.id)!, x: rect.x, y: rect.y })),
			{ mode: "type" },
		);
		expect(again.moves).toEqual([]);
	});

	test("the summary names what is there", () => {
		expect(organizeSummary(organize(scattered, { mode: "type" }), "type")).toBe("10 blocks: 3 notes, 2 images, 1 link, 1 repo, 2 code excerpts, 1 group");
		expect(organizeSummary(organize([], { mode: "type" }), "type")).toBe("Nothing on the canvas to organize.");
	});
});

describe("organize by proximity", () => {
	/** Two batches far apart, and three blocks floating on their own. */
	const islands: OrganizeItem[] = [
		// Top-left batch: overlapping notes and an image.
		item("a1", "note", 0, 0, 200, 100),
		item("a2", "image", 150, 60, 200, 100),
		item("a3", "note", 60, 180, 200, 100),
		// Far right batch: a repo with its excerpt nearby, and a link.
		item("b1", "repo", 3000, 0, 280, 140),
		item("b2", "link", 3300, 40, 240, 100),
		item("b3", "code", 3100, 200, 290, 120, { repoBlockId: "b1" }),
		// Loose.
		item("x1", "note", 1500, 1500),
		item("x2", "file", 0, 2600),
		item("x3", "image", 5000, 3000),
	];

	test("finds the islands and the loose blocks", () => {
		const found = islandsOf(islands, 120);
		expect(found.islands.map((island) => island.map((i) => i.id).sort())).toEqual([
			["a1", "a2", "a3"],
			["b1", "b2", "b3"],
		]);
		expect(found.loose.map((i) => i.id).sort()).toEqual(["x1", "x2", "x3"]);
		// A code block belongs with its repo, however far it lies from it.
		const far = islandsOf([item("r", "repo", 0, 0), item("c", "code", 4000, 4000, 200, 100, { repoBlockId: "r" })], 120);
		expect(far.islands.length).toBe(1);
	});

	test("each island is tidied where it is; the loose ones are collected together, apart from the islands", () => {
		const plan = organize(islands, { mode: "proximity", distance: 120 });
		expect([plan.islands, plan.inIslands, plan.loose]).toEqual([2, 6, 3]);
		noOverlaps(plan.after);
		const centre = (ids: string[], rects: OrganizedRect[]) => {
			const of = rects.filter((r) => ids.includes(r.id));
			const x = Math.min(...of.map((r) => r.x));
			const y = Math.min(...of.map((r) => r.y));
			return { x: (x + Math.max(...of.map((r) => r.x + r.w))) / 2, y: (y + Math.max(...of.map((r) => r.y + r.h))) / 2 };
		};
		// Each island stays around its own centre.
		for (const ids of [
			["a1", "a2", "a3"],
			["b1", "b2", "b3"],
		]) {
			const was = centre(ids, plan.before);
			const now = centre(ids, plan.after);
			expect(Math.abs(now.x - was.x)).toBeLessThan(200);
			expect(Math.abs(now.y - was.y)).toBeLessThan(200);
		}
		// Inside an island: by type, the notes together, the repo with its code beside it.
		expect(at(plan, "a3")).toMatchObject({ x: at(plan, "a1").x + 200 + 24, y: at(plan, "a1").y });
		// The image is a section of its own: beside the notes or under them, a section gap away.
		const image = at(plan, "a2");
		expect(image.x >= at(plan, "a3").x + 200 + 72 || image.y >= at(plan, "a1").y + 100 + 72).toBe(true);
		expect(at(plan, "b3").x).toBe(at(plan, "b1").x + 280 + 24);
		// The loose blocks are one tidy area to the right of every island, near each other now.
		const islandRight = Math.max(...plan.after.filter((r) => !r.id.startsWith("x")).map((r) => r.x + r.w));
		const loose = plan.after.filter((r) => r.id.startsWith("x"));
		for (const rect of loose) expect(rect.x).toBeGreaterThan(islandRight);
		expect(islandsOf(loose.map((r) => ({ ...r, type: "note" as const })), 120).islands.length).toBe(1);
		expect(organizeSummary(plan, "proximity")).toBe("6 blocks in 2 islands, 3 loose");
	});

	test("islands that would overlap once tidied are pushed apart", () => {
		// Two dense batches whose tidy grids are wider than the room between them.
		const a = Array.from({ length: 9 }, (_, i) => item(`a${i}`, "note", 400 + (i % 3) * 30, 400 + Math.floor(i / 3) * 30, 280, 160));
		const b = Array.from({ length: 9 }, (_, i) => item(`b${i}`, "image", 900 + (i % 3) * 30, 400 + Math.floor(i / 3) * 30, 230, 180));
		const plan = organize([...a, ...b], { mode: "proximity", distance: 120 });
		expect(plan.islands).toBe(2);
		noOverlaps(plan.after);
	});

	test("with nothing near anything, every block is collected into one area where the content began", () => {
		const plan = organize([item("p", "note", 100, 100), item("q", "note", 2000, 2000), item("r", "link", 4000, 300)], { mode: "proximity" });
		expect([plan.islands, plan.loose]).toEqual([0, 3]);
		expect(Math.min(...plan.after.map((r) => r.x))).toBe(100);
		expect(Math.min(...plan.after.map((r) => r.y))).toBe(100);
		noOverlaps(plan.after);
		expect(organizeSummary(plan, "proximity")).toBe("3 blocks, none near another: all collected into one area.");
	});
});

test("boxGap is the empty space between two boxes", () => {
	expect(boxGap({ x: 0, y: 0, w: 100, h: 100 }, { x: 150, y: 0, w: 10, h: 10 })).toBe(50);
	expect(boxGap({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 50, w: 100, h: 100 })).toBe(0);
	expect(boxGap({ x: 0, y: 0, w: 100, h: 100 }, { x: 130, y: 140, w: 10, h: 10 })).toBe(50);
});

describe("treeLayout", () => {
	const node = (id: string, children: string[] = [], w = 240, h = 120): TreeNode => ({ id, w, h, children });
	const tree = (...list: TreeNode[]) => new Map(list.map((n) => [n.id, n]));
	const rects = (nodes: Map<string, TreeNode>, places: { id: string; x: number; y: number }[]): OrganizedRect[] => places.map((p) => ({ id: p.id, kind: "note", x: p.x, y: p.y, w: nodes.get(p.id)!.w, h: nodes.get(p.id)!.h }));

	test("grows to the right, one column per depth, parents centred on their children, nothing overlapping", () => {
		const nodes = tree(node("root", ["a", "b", "c"]), node("a", ["a1", "a2"]), node("b", [], 320, 300), node("c", ["c1"]), node("a1"), node("a2", [], 240, 60), node("c1"), node("loose"));
		const places = treeLayout("root", nodes, { x: 100, y: 50 });
		const at = (id: string) => places.find((p) => p.id === id)!;
		// The root keeps its place; what its arrows do not reach is left out.
		expect(places[0]).toEqual({ id: "root", x: 100, y: 50 });
		expect(places.map((p) => p.id).sort()).toEqual(["a", "a1", "a2", "b", "c", "c1", "root"]);
		// Depth 1 starts after the root's width; depth 2 after the widest block of depth 1 (b, 320).
		expect(at("a").x).toBe(100 + 240 + TREE_GAP.x);
		expect(at("b").x).toBe(at("a").x);
		expect(at("a1").x).toBe(at("a").x + 320 + TREE_GAP.x);
		// Children are stacked in order, top to bottom.
		expect(at("a").y).toBeLessThan(at("b").y);
		expect(at("b").y).toBeLessThan(at("c").y);
		// A parent sits centred on the band of its children.
		const a1 = at("a1");
		const a2 = at("a2");
		expect(at("a").y + 60).toBeCloseTo((a1.y + a2.y + 60) / 2, 0);
		noOverlaps(rects(nodes, places));
	});

	test("a block reached twice, or through a cycle, is placed once", () => {
		const nodes = tree(node("root", ["a", "b"]), node("a", ["shared"]), node("b", ["shared", "root"]), node("shared", ["a"]));
		const places = treeLayout("root", nodes, { x: 0, y: 0 });
		expect(places.map((p) => p.id).sort()).toEqual(["a", "b", "root", "shared"]);
		noOverlaps(rects(nodes, places));
	});

	test("a wide, deep tree of varied sizes never overlaps", () => {
		const list: TreeNode[] = [];
		let next = 0;
		const grow = (id: string, depth: number) => {
			const children = depth < 4 ? Array.from({ length: 1 + ((next * 7) % 4) }, () => `n${++next}`) : [];
			list.push(node(id, children, 160 + ((next * 37) % 200), 60 + ((next * 53) % 260)));
			for (const child of children) grow(child, depth + 1);
		};
		grow("root", 0);
		const nodes = tree(...list);
		const places = treeLayout("root", nodes, { x: 0, y: 0 });
		expect(places).toHaveLength(list.length);
		noOverlaps(rects(nodes, places));
	});

	test("an unknown root places nothing", () => {
		expect(treeLayout("nope", tree(node("a")), { x: 0, y: 0 })).toEqual([]);
	});
});
