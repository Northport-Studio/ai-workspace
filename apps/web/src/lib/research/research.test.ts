// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { linkResearch, researchHtml } from "./render.ts";
import { agoText, categoryTree, citeHtml, freshness, inCategory, researchHref, scopeChip, shownRows, withoutSources, type ResearchRow } from "./research.ts";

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

const lantern = { projectId: "p-lan", orgName: "Northport" };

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
		expect(scopeChip(r, lantern)?.label).toBe("From Driftwood");
	});
	test("own research shared out counts the projects", () => {
		const share = (name: string) => ({ project: { id: name, key: null, name }, versionMode: "latest" as const, pinnedVersion: null });
		expect(scopeChip(row({ scope: "projects", sharedWith: [share("Tidepool"), share("Driftwood")] }), lantern)?.label).toBe("Shared · 2 projects");
		expect(scopeChip(row({ scope: "projects", sharedWith: [share("Tidepool")] }), lantern)?.label).toBe("Shared · Tidepool");
		expect(scopeChip(row({ scope: "projects" }), lantern)?.label).toBe("Shared");
	});
	test("own research kept to the project says nothing", () => {
		expect(scopeChip(row(), lantern)).toBeNull();
	});
	test("in the org's view, a project's research names the project", () => {
		const org = { projectId: null, orgName: "Northport" };
		expect(scopeChip(row(), org)?.label).toBe("Lantern");
		expect(scopeChip(row({ scope: "projects" }), org)?.label).toBe("Lantern");
	});
});

describe("finding research", () => {
	test("a category filter takes what is under it, however it was typed", () => {
		expect(inCategory("Rendering/Shadows", "Rendering")).toBe(true);
		expect(inCategory("Rendering / Shadows", "Rendering/Shadows")).toBe(true);
		expect(inCategory("Renderingx", "Rendering")).toBe(false);
		expect(inCategory("Audio", null)).toBe(true);
	});
	test("a search needs every word, anywhere in the title, summary, topic or tags", () => {
		const rows = [row({ id: "a", title: "Bloom", category: "Rendering/Post", tags: ["glow"] }), row({ id: "b", title: "Mixing", category: "Audio", summary: "Glow of tape." })];
		const ids = (q: string, category: string | null = null) => shownRows(rows, { q, category }).map((r) => r.id);
		expect(ids("")).toEqual(["a", "b"]);
		expect(ids("glow")).toEqual(["a", "b"]);
		expect(ids("GLOW rendering")).toEqual(["a"]);
		expect(ids("glow", "Audio")).toEqual(["b"]);
		expect(ids("nothing")).toEqual([]);
	});
	test("the category tree sums parents, by name", () => {
		const tree = categoryTree({ "Rendering/Shadows": 3, "Rendering/Post": 1, Rendering: 1, Audio: 2 });
		expect(tree.map((n) => [n.name, n.count])).toEqual([
			["Audio", 2],
			["Rendering", 5],
		]);
		expect(tree[1]!.children.map((n) => [n.path, n.count])).toEqual([
			["Rendering/Post", 1],
			["Rendering/Shadows", 3],
		]);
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

describe("a research doc's text", () => {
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
	test("all of it shows, but for a sources list of its own", () => {
		const text = withoutSources(md);
		for (const kept of ["Shadows decide", "## Details", "## Filtering", "## not a heading", "Measured on the target [2]."]) expect(text).toContain(kept);
		expect(text).not.toContain("A paper");
		expect(withoutSources(`${md}\n## Not verified\nOne claim.`)).toContain("One claim.");
		const html = researchHtml(md, 2);
		expect(html).toContain("<h2>In depth</h2>");
		expect(html).toContain('<a href="#src-2">2</a>');
	});
	test("links to other research open its doc; an unknown one stays as its title; code is left alone", () => {
		const href = (id: string) => (id === "res_1" ? "/np/lan/docs/d1" : undefined);
		expect(linkResearch("See [[research:res_1]](Tides) and [Gyres](res_1), not [[research:res_2]](Hidden). `[x](res_1)`", href)).toBe("See [Tides](/np/lan/docs/d1) and [Gyres](/np/lan/docs/d1), not Hidden. `[x](res_1)`");
		expect(researchHtml("See [[research:res_1]](Tides).", 0, href)).toContain('<a href="/np/lan/docs/d1">Tides</a>');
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
