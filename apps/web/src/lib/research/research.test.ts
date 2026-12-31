// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import {
	agoText,
	categoryTree,
	citeHtml,
	freshness,
	groupByCategory,
	groupByLayer,
	inCategory,
	layerSections,
	relevance,
	researchHref,
	scopeChip,
	sectionsAt,
	versionState,
	type ResearchRow,
} from "./research.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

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

const lantern = { projectId: "p-lan", projectName: "Lantern", orgName: "Northport" };

describe("agoText", () => {
	test("reads days, weeks, months and years", () => {
		expect(agoText(ago(0), NOW)).toBe("today");
		expect(agoText(ago(1), NOW)).toBe("yesterday");
		expect(agoText(ago(4), NOW)).toBe("4 days ago");
		expect(agoText(ago(21), NOW)).toBe("3 weeks ago");
		expect(agoText(ago(31), NOW)).toBe("1 month ago");
		expect(agoText(ago(400), NOW)).toBe("1 year ago");
		expect(agoText(null, NOW)).toBe("never");
	});
});

describe("freshness", () => {
	test("stale once the refresh window is past", () => {
		const f = freshness({ lastCheckedAt: ago(100), updatedAt: ago(200), refreshDays: 90 }, NOW);
		expect(f.stale).toBe(true);
		expect(f.tone).toBe("danger");
		expect(f.label).toBe("3 months ago");
	});
	test("amber late in the window, green early", () => {
		expect(freshness({ lastCheckedAt: ago(70), updatedAt: ago(70), refreshDays: 90 }, NOW).tone).toBe("warn");
		expect(freshness({ lastCheckedAt: ago(10), updatedAt: ago(10), refreshDays: 90 }, NOW).tone).toBe("ok");
	});
	test("never checked counts from the last change; no keep-fresh is never stale", () => {
		expect(freshness({ lastCheckedAt: null, updatedAt: ago(100), refreshDays: 30 }, NOW).stale).toBe(true);
		const f = freshness({ lastCheckedAt: null, updatedAt: ago(400), refreshDays: null }, NOW);
		expect(f.stale).toBe(false);
		expect(f.tone).toBe("warn");
		expect(f.next).toBeNull();
	});
	test("the API's stale flag wins", () => {
		expect(freshness({ lastCheckedAt: ago(1), updatedAt: ago(1), refreshDays: 90, stale: true }, NOW).stale).toBe(true);
	});
});

describe("scopeChip", () => {
	test("org research shows the org", () => {
		expect(scopeChip(row({ scope: "org", via: "org" }), lantern)).toEqual({ label: "Northport", icon: "building-2", tone: "org" });
	});
	test("research shared with the project names its maker", () => {
		const r = row({ homeProjectId: "p-drw", madeIn: { id: "p-drw", key: "DRW", name: "Driftwood" }, scope: "projects", via: "shared" });
		expect(scopeChip(r, lantern).label).toBe("From Driftwood");
	});
	test("own research shared out counts the projects", () => {
		const share = (name: string) => ({ project: { id: name, key: null, name }, versionMode: "latest" as const, pinnedVersion: null });
		expect(scopeChip(row({ scope: "projects", sharedWith: [share("Tidepool"), share("Driftwood")] }), lantern).label).toBe("Shared · 2 projects");
		expect(scopeChip(row({ scope: "projects", sharedWith: [share("Tidepool")] }), lantern).label).toBe("Shared · Tidepool");
		expect(scopeChip(row({ scope: "projects" }), lantern).label).toBe("Shared");
	});
	test("own research kept to the project", () => {
		expect(scopeChip(row(), lantern)).toEqual({ label: "Lantern only", icon: "lock", tone: "neutral" });
	});
	test("in the org's view, a project's research names the project", () => {
		const org = { projectId: null, projectName: "", orgName: "Northport" };
		expect(scopeChip(row(), org).label).toBe("Lantern only");
		expect(scopeChip(row({ scope: "projects" }), org).label).toBe("Lantern");
	});
});

describe("relevance", () => {
	test("ranks by use, own research and foundations higher", () => {
		expect(relevance({ uses: 8, via: "shared", layer: "deep" }).label).toBe("Core");
		expect(relevance({ uses: 0, via: "shared", layer: "deep" }).label).toBe("Low");
		expect(relevance({ uses: 1, via: "own", layer: "topic" }).level).toBe(4);
		expect(relevance({ uses: 0, via: "own", layer: "foundation" }).level).toBe(3);
	});
});

describe("grouping", () => {
	const rows = [
		row({ id: "a", title: "Bloom", layer: "deep", category: "Rendering/Post" }),
		row({ id: "b", title: "Audio basics", layer: "foundation", category: "Audio" }),
		row({ id: "c", title: "Shadows", layer: "topic", category: "Rendering/Shadows" }),
		row({ id: "d", title: "Rendering 101", layer: "foundation", category: "Rendering" }),
	];
	test("by layer, Foundations first, titles in order, empty layers left out", () => {
		const g = groupByLayer(rows);
		expect(g.map((x) => x.layer)).toEqual(["foundation", "topic", "deep"]);
		expect(g[0]!.rows.map((r) => r.id)).toEqual(["b", "d"]);
		expect(groupByLayer(rows.filter((r) => r.layer !== "topic")).map((x) => x.layer)).toEqual(["foundation", "deep"]);
	});
	test("by top category, biggest first, layers in order inside", () => {
		const g = groupByCategory(rows);
		expect(g.map((x) => x.category)).toEqual(["Rendering", "Audio"]);
		expect(g[0]!.rows.map((r) => r.id)).toEqual(["d", "c", "a"]);
	});
	test("a category filter takes what is under it", () => {
		expect(inCategory("Rendering/Shadows", "Rendering")).toBe(true);
		expect(inCategory("Renderingx", "Rendering")).toBe(false);
		expect(inCategory("Audio", null)).toBe(true);
	});
	test("the category tree sums parents", () => {
		const tree = categoryTree({ "Rendering/Shadows": 3, "Rendering/Post": 1, Rendering: 1, Audio: 2 });
		expect(tree.map((n) => [n.name, n.count])).toEqual([
			["Rendering", 5],
			["Audio", 2],
		]);
		expect(tree[0]!.children.map((n) => [n.path, n.count])).toEqual([
			["Rendering/Shadows", 3],
			["Rendering/Post", 1],
		]);
	});
});

describe("versionState", () => {
	const share = (versionMode: "latest" | "pinned", pinnedVersion: number | null) => ({ project: { id: "p-drw", key: "DRW", name: "Driftwood" }, versionMode, pinnedVersion });
	test("all on latest, pinned behind, pinned at, refreshing", () => {
		expect(versionState(row({ version: 3, sharedWith: [share("latest", null)] })).label).toBe("All on latest");
		expect(versionState(row({ version: 3, sharedWith: [share("pinned", 2)] })).label).toBe("DRW on v2, v3 out");
		expect(versionState(row({ version: 2, sharedWith: [share("pinned", 2)] })).label).toBe("DRW pinned at v2");
		expect(versionState(row({ refreshing: true })).label).toBe("Refresh running");
	});
});

describe("researchHref", () => {
	const at = { org: "np", scope: "lan", projectId: "p-lan", keyOf: (id: string) => (id === "p-drw" ? "drw" : null) };
	test("own doc, another project's, the org library's", () => {
		expect(researchHref({ docId: "d1", homeProjectId: "p-lan" }, at)).toBe("/np/lan/docs/d1");
		expect(researchHref({ docId: "d2", homeProjectId: "p-drw" }, at)).toBe("/np/drw/docs/d2");
		expect(researchHref({ docId: "d3", homeProjectId: "p-lib" }, at)).toBe("/np/lan/docs/d3?home=p-lib");
	});
});

describe("layerSections", () => {
	const md = [
		"Shadows decide how grounded a scene feels.",
		"",
		"## Details",
		"Cascades split the frustum [1].",
		"## Filtering",
		"PCF against PCSS [1, 2].",
		"```",
		"## not a heading",
		"```",
		"## In depth",
		"Measured on the target [2].",
		"## Sources",
		"1. A paper",
	].join("\n");
	test("splits into layers, keeps sections in the layer they follow, drops Sources", () => {
		const s = layerSections(md);
		expect(s.map((x) => [x.depth, x.heading])).toEqual([
			["overview", ""],
			["details", "Details"],
			["details", "Filtering"],
			["deep", "In depth"],
		]);
		expect(s[2]!.body).toContain("## not a heading");
	});
	test("each depth adds detail", () => {
		const s = layerSections(md);
		expect(sectionsAt(s, "overview")).toHaveLength(1);
		expect(sectionsAt(s, "details")).toHaveLength(3);
		expect(sectionsAt(s, "deep")).toHaveLength(4);
	});
});

describe("citeHtml", () => {
	test("numbers that name a source become links, outside code", () => {
		const html = "<p>Cascades [1] and PCSS [1, 2], not [9].</p><pre><code>a[1]</code></pre><p>see <code>x[2]</code></p>";
		const out = citeHtml(html, 2);
		expect(out).toContain('Cascades<sup class="cite"><a href="#src-1">1</a></sup>');
		expect(out).toContain('<a href="#src-1">1</a>,<a href="#src-2">2</a>');
		expect(out).toContain(" [9]");
		expect(out).toContain("<pre><code>a[1]</code></pre>");
		expect(out).toContain("<code>x[2]</code>");
	});
});
