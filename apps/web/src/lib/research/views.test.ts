// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { OrgResearch } from "@yard/shared/contract";
import type { ResearchRow } from "./research.ts";
import { filterChips, libraryGroups, orgRows, orgSide, projectSide, readQuery, rowView, sideActive, withQuery } from "./views.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function row(over: Partial<ResearchRow> = {}): ResearchRow {
	return {
		id: "r1",
		orgId: "o1",
		homeProjectId: "p-lan",
		madeIn: { id: "p-lan", key: "LAN", name: "Lantern" },
		docId: "d1",
		objectId: null,
		title: "Shadow maps",
		summary: null,
		layer: "topic",
		category: "Rendering/Shadows",
		tags: [],
		scope: "project",
		version: 1,
		confidence: "high",
		lastCheckedAt: ago(3),
		refreshDays: 90,
		stale: false,
		reviewerId: null,
		agentsCanCite: true,
		madeBy: null,
		createdAt: ago(100),
		updatedAt: ago(3),
		via: "own",
		canEdit: true,
		uses: 0,
		examples: 0,
		sourceCount: 0,
		sharedWith: [],
		...over,
	};
}

const rows = [
	row(),
	row({ id: "r2", docId: "d2", title: "Colour spaces", layer: "foundation", category: "Rendering/Colour", via: "org", scope: "org" }),
	row({ id: "r3", docId: "d3", title: "Netcode", layer: "deep", category: "Networking", via: "shared", homeProjectId: "p-drw", madeIn: { id: "p-drw", key: "DRW", name: "Driftwood" }, stale: true }),
];

describe("research views", () => {
	test("the address query reads and writes back", () => {
		const q = readQuery(new URLSearchParams("view=category&layer=deep&stale=1&category=Rendering"));
		expect(q).toEqual({ view: "category", layer: "deep", category: "Rendering", via: null, stale: true });
		expect(withQuery(q, { category: null })).toBe("?view=category&layer=deep&stale=1");
		expect(withQuery(readQuery(new URLSearchParams("layer=nope")), {})).toBe("");
		expect(sideActive(q, null)).toBe("cat:Rendering");
		expect(sideActive(null, "d1")).toBe("doc:d1");
	});

	test("the project's side: layers, sharing, the category tree open where asked", () => {
		const side = projectSide({ rows, counts: null, projectName: "Lantern", orgName: "Northport", pageHref: (q) => `/lib${q}`, docHref: (r) => `/doc/${r.docId}`, active: "library", openCategory: "Rendering/Shadows" });
		expect(side.total).toBe(3);
		expect(side.groups[0]!.items.map((i) => [i.label, i.count])).toEqual([["Research library", 3], ["Foundations", 1], ["Topics", 1], ["Deep dives", 1]]);
		expect(side.groups[1]!.items.map((i) => i.label)).toEqual(["Made in Lantern", "Shared with Lantern", "Northport research"]);
		const rendering = side.categories.find((c) => c.name === "Rendering")!;
		expect(rendering.count).toBe(2);
		expect(rendering.open).toBe(true);
		expect(rendering.children.find((c) => c.name === "Shadows")!.docs.map((d) => d.href)).toEqual(["/doc/d1"]);
	});

	test("rows carry their scope chip and freshness; groups follow the layers", () => {
		const views = rows.map((r) => rowView(r, { viewer: { projectId: "p-lan", projectName: "Lantern", orgName: "Northport" }, href: (x) => `/doc/${x.docId}`, now: NOW }));
		expect(views.map((v) => v.chip.label)).toEqual(["Lantern only", "Northport", "From Driftwood"]);
		expect(views[2]!.fresh.stale).toBe(true);
		expect(libraryGroups(views, "layer", "Lantern").map((g) => g.label)).toEqual(["Foundations", "Topics", "Deep dives"]);
		expect(libraryGroups(views, "category", "Lantern").map((g) => g.label)).toEqual(["Rendering", "Networking"]);
	});

	test("category filters: All, then the top categories biggest first", () => {
		const chips = filterChips(rows, null, "Rendering/Colour", (c) => (c ? `?category=${c}` : ""));
		expect(chips.map((c) => [c.label, c.count, c.on])).toEqual([["All", 3, false], ["Rendering", 2, true], ["Networking", 1, false]]);
	});

	test("the org's rows: org research first, each once; its side lists the projects", () => {
		const data = { org: [rows[1]!], shared: [rows[0]!, rows[1]!], projects: [{ project: { id: "p-lan", key: "LAN", name: "Lantern" }, made: 1, shared: 1, uses: 4 }], sharedThisWeek: 1, counts: { total: 2, stale: 0, layers: { foundation: 1, topic: 1, deep: 0 }, categories: {}, via: { own: 0, shared: 1, org: 1 } }, libraryProjectId: "p-lib" } as OrgResearch;
		expect(orgRows(data).map((r) => [r.id, r.via])).toEqual([["r2", "org"], ["r1", "shared"]]);
		const side = orgSide({ data, orgName: "Northport", pageHref: (q) => q, docHref: () => "", active: null, openCategory: null, hueOf: () => 3 });
		expect(side.groups[2]!.items).toEqual([{ key: "project:p-lan", label: "Lantern", hue: 3, count: 2, href: "?project=p-lan" }]);
	});
});
