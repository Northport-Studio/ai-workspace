import { describe, expect, test } from "bun:test";
import { canvasOps, chatViewScope, checkSvg, checkView, componentRefs, componentScope, frameCsp, frameData, frameDocument, moduleRefs, normalizeComponent, normalizeView, parseSvg, readFrameMessage, renderSvg, run, sparkPoints, splitViewFences, SvgError, viewDraftFiles } from "./index.ts";

const view = (body: unknown[], extra: Record<string, unknown> = {}) => ({ title: "T", slot: "home.card", body, ...extra });

describe("layout nodes", () => {
	test("a grid with named areas places its children; rows name the same number of columns", () => {
		const v = normalizeView(view([{ grid: { areas: ["head head", "chart side"], children: [{ text: "Hi", area: "head" }, { type: "stat", value: "3", label: "Open", area: "side" }] } }]));
		expect(v.body[0]!.areas).toEqual(["head head", "chart side"]);
		expect(v.body[0]!.children![0]!.area).toBe("head");
		expect(checkView(view([{ grid: { areas: ["a b", "c"], children: [] } }]))).toMatchObject({ ok: false, path: "body.0.grid.areas" });
		expect(checkView(view([{ text: "x", area: "Not Ok" }])).ok).toBe(false);
	});

	test("split takes a ratio, card a tone, section a subtitle", () => {
		expect(checkView(view([{ split: { ratio: "1:2", children: [{ text: "a" }, { text: "b" }] } }])).ok).toBe(true);
		expect(checkView(view([{ split: { ratio: "wide" } }])).ok).toBe(false);
		expect(checkView(view([{ card: { tone: "accent", children: [] } }])).ok).toBe(true);
		expect(checkView(view([{ section: { title: "A", subtitle: "B", collapsible: true, collapsed: true, children: [] } }])).ok).toBe(true);
	});
});

describe("stat", () => {
	test("needs a value and a label, and draws a trend line from a list", () => {
		expect(checkView(view([{ stat: { value: "{{ len(issues) }}", label: "Open", delta: "+3", trend: "days", trendField: "n", good: "down" } }])).ok).toBe(true);
		expect(checkView(view([{ stat: { label: "Open" } }]))).toMatchObject({ ok: false, path: "body.0.stat.value" });
		expect(sparkPoints([1, 2, 3], 100, 30)).toBe("0,29 50,15 100,1");
		expect(sparkPoints([5, 5], 10, 10)).toBe("0,5 10,5");
		expect(sparkPoints([], 10, 10)).toBe("");
		expect(run("spark(xs, 100, 30)", { xs: [1, 2, 3] })).toBe("0,29 50,15 100,1");
		expect(run("scale(5, 0, 10, 0, 300)", {})).toBe(150);
	});
});

describe("svg sanitizer", () => {
	test("keeps drawing elements and drops scripts, handlers, outside links and styles", () => {
		const { nodes, problems } = parseSvg('<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="5" height="5" fill="accent"/><foreignObject><div>hi</div></foreignObject><image href="https://evil.test/x.png"/><use href="https://evil.test/#a"/><circle style="fill:red" r="2"/><path fill="url(https://evil.test/#g)" d="M0 0"/></svg>');
		const out = renderSvg(nodes, {});
		for (const dropped of ["script", "onclick", "foreignObject", "evil.test", "style="]) expect(out).not.toContain(dropped);
		expect(out).toContain('fill="var(--accent)"');
		expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
		expect(problems.length).toBeGreaterThanOrEqual(6);
	});

	test("refuses javascript: and data: values, even with spaces or case", () => {
		expect(() => checkSvg('<svg><use href="java\nscript:alert(1)"/></svg>')).toThrow(SvgError);
		expect(() => checkSvg('<svg><rect fill="DATA:text/html,x"/></svg>')).toThrow(SvgError);
		expect(() => checkSvg('<svg><a href="#x"><rect/></a></svg>')).toThrow(/links/);
		expect(() => checkSvg('<svg><rect width="4"/><use href="#r"/></svg>')).not.toThrow();
	});

	test("binds data with escaping and repeats with data-each; a bound value cannot add markup or links", () => {
		const { nodes } = parseSvg('<svg viewBox="0 0 100 40"><rect data-each="bars" x="{{ $index * 20 }}" height="{{ $item.v }}" fill="{{ $item.c }}"/><text x="0" y="10">{{ label }}</text><use href="{{ ref }}"/></svg>');
		const out = renderSvg(nodes, { bars: [{ v: 3, c: "ok" }, { v: 7, c: "javascript:alert(1)" }], label: '<script>"x"</script>', ref: "https://evil.test/a" }, { title: "Bars" });
		expect(out).toContain('x="0"');
		expect(out).toContain('x="20"');
		expect(out).toContain('fill="var(--ok)"');
		expect(out).not.toContain("javascript");
		expect(out).toContain("&lt;script&gt;");
		expect(out).not.toContain("evil.test");
		expect(out).toContain('aria-label="Bars"');
	});

	test("a view's svg is checked with a path", () => {
		expect(checkView(view([{ svg: { markup: "<svg><script>x</script></svg>" } }]))).toMatchObject({ ok: false, path: "body.0.svg.markup" });
		expect(checkView(view([{ svg: { markup: '<svg viewBox="0 0 4 4"><circle r="2"/></svg>', title: "Dot" } }])).ok).toBe(true);
	});
});

describe("canvas", () => {
	test("shapes become plain draw steps from data, colours from the tokens only", () => {
		const v = normalizeView(view([{ canvas: { width: 100, height: 40, shapes: [{ shape: "rect", each: "bars", x: "$index * 20", y: "40 - $item", w: 16, h: "$item", fill: "accent" }, { shape: "polyline", points: "spark(bars, 100, 40)", stroke: "ok" }, { shape: "text", x: 0, y: 10, text: "{{ title }}" }, { shape: "path", d: "M0 0 L10 10" }, { shape: "path", d: "{{ evil }}" }, { shape: "circle", x: 1, y: 1, fill: "red" }] } }]));
		const ops = canvasOps(v.body[0]!.shapes as never, { bars: [10, 20], title: "Opened", evil: "M0 0');alert(1)//" });
		expect(ops.filter((o) => o.op === "rect").map((o) => (o as { x: number }).x)).toEqual([0, 20]);
		expect(ops.find((o) => o.op === "lines")).toMatchObject({ points: [[0, 39], [100, 1]], style: { stroke: "ok" } });
		expect(ops.find((o) => o.op === "text")).toMatchObject({ text: "Opened" });
		expect(ops.filter((o) => o.op === "path")).toHaveLength(1);
		expect(ops.find((o) => o.op === "circle")!.style.fill).toBeNull();
	});

	test("refuses unknown shape props", () => {
		expect(checkView(view([{ canvas: { shapes: [{ shape: "rect", onclick: "x" }] } }])).ok).toBe(false);
		expect(checkView(view([{ canvas: { shapes: [] } }])).ok).toBe(false);
	});
});

describe("frame", () => {
	test("has either src or html, and data names what it is sent", () => {
		expect(checkView(view([{ frame: { html: "<b>hi</b>", data: "issues" } }])).ok).toBe(true);
		expect(checkView(view([{ frame: "ui/map.js" }])).ok).toBe(true);
		expect(checkView(view([{ frame: { height: 100 } }])).ok).toBe(false);
		expect(checkView(view([{ frame: { src: "a.js", html: "<b/>" } }])).ok).toBe(false);
	});

	test("no network unless the mod lists hosts; only https to valid hosts", () => {
		expect(frameCsp(null)).toContain("connect-src 'none'");
		const csp = frameCsp(null, ["api.example.com", "*.atlassian.net", "evil.test; script-src *", "http://x"]);
		expect(csp).toContain("connect-src https://api.example.com https://*.atlassian.net;");
		expect(csp).not.toContain("script-src *");
		const doc = frameDocument({ html: "<p id=x>hi</p>", assetOrigin: null, theme: "light", network: ["api.example.com"] });
		expect(doc).toContain("<p id=x>hi</p>");
		expect(doc).toContain("connect-src https://api.example.com");
		expect(doc).not.toContain("allow-same-origin");
	});

	test("messages: data goes as plain JSON, height and ready come back, nothing else", () => {
		expect(frameData({ a: 1, f: () => 1, d: new Date(0) })).toEqual({ yard: 1, type: "data", payload: { a: 1, d: "1970-01-01T00:00:00.000Z" } });
		const cyclic: Record<string, unknown> = {};
		cyclic.self = cyclic;
		expect(frameData(cyclic).payload).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "resize", height: 99999 })).toEqual({ type: "resize", height: 2000 });
		expect(readFrameMessage({ yard: 1, type: "resize", height: "big" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "ready" })).toEqual({ type: "ready" });
		expect(readFrameMessage({ yard: 1, type: "navigate", to: "https://x" })).toBeNull();
	});
});

describe("modules", () => {
	test("a module is one of Yard's by name, found wherever the view draws it", () => {
		const view = normalizeView({ title: "Plan", slot: "pane.tab", body: [{ text: "Above" }, { tabs: { tabs: [{ label: "Plan", body: [{ module: { src: "yard:plan", with: { mode: "board" } } }] }] } }] });
		expect(moduleRefs(view.body)).toEqual(["yard:plan"]);
		expect(() => normalizeView({ title: "x", slot: "pane.tab", body: [{ module: { src: "./page.js" } }] })).toThrow("runs in a frame");
		expect(() => normalizeView({ title: "x", slot: "pane.tab", body: [{ module: { src: "yard:plan", code: "alert(1)" } }] })).toThrow();
	});
});

describe("components", () => {
	test("a component file is checked; its scope is its params only", () => {
		const def = normalizeComponent({ params: { label: { required: true }, value: { default: 0 } }, body: [{ stat: { value: "{{ value }}", label: "{{ label }}" } }] });
		expect(def.body[0]!.type).toBe("stat");
		expect(componentScope(def, { label: "Open", secret: "no" })).toEqual({ scope: { label: "Open", value: 0 }, missing: [] });
		expect(componentScope(def, {}).missing).toEqual(["label"]);
		expect(() => normalizeComponent({ body: [] })).toThrow();
	});

	test("views use components by name and the names are found", () => {
		const v = normalizeView(view([{ component: { name: "statRow", with: { label: "Open" } } }, { tabs: { tabs: [{ label: "A", body: [{ component: { name: "jira/issueCard" } }] }] } }]));
		expect(componentRefs(v.body).sort()).toEqual(["jira/issueCard", "statRow"]);
		expect(checkView(view([{ component: { name: "bad name" } }])).ok).toBe(false);
	});
});

describe("views in chat", () => {
	test("a reply splits into text and views; data is value only", () => {
		const reply = 'Here it is:\n\n```view\n{"title":"Opened","data":{"days":{"value":[1,2,3]}},"body":[{"stat":{"value":"{{ last(days) }}","label":"Opened","trend":"days"}}]}\n```\n\nWant more?';
		const parts = splitViewFences(reply);
		expect(parts.map((p) => p.kind)).toEqual(["text", "view", "text"]);
		const v = parts[1]!;
		if (v.kind !== "view") throw new Error("no view");
		expect(v.view.slots).toEqual(["chat.card"]);
		expect(chatViewScope(v.view)).toEqual({ days: [1, 2, 3] });
		const query = splitViewFences('```view\n{"data":{"x":{"query":{"kind":"issue"}}},"body":[]}\n```');
		expect(query[0]).toMatchObject({ kind: "bad-view", message: expect.stringContaining("value") });
		expect(splitViewFences("```view\nnot json\n```")[0]!.kind).toBe("bad-view");
		expect(splitViewFences("no views")).toEqual([{ kind: "text", text: "no views" }]);
	});

	test("save to mod writes the view and adds it to mod.json, new or existing", () => {
		const source = { title: "Opened per day", slot: "chat.card", body: [{ text: "x" }] };
		const fresh = viewDraftFiles(source, { manifest: null, files: [], id: "my-stats", name: "My stats" });
		expect(JSON.parse(fresh["mod.json"]!)).toMatchObject({ id: "my-stats", name: "My stats", version: "0.1.0", views: ["views/opened-per-day.json"] });
		expect(JSON.parse(fresh["views/opened-per-day.json"]!).slot).toEqual(["chat.card", "home.card"]);
		const existing = viewDraftFiles(source, { manifest: JSON.stringify({ id: "a", name: "A", version: "1.0.0", views: ["views/opened-per-day.json"] }), files: ["mod.json", "views/opened-per-day.json"], id: "a" });
		expect(JSON.parse(existing["mod.json"]!).views).toEqual(["views/opened-per-day.json", "views/opened-per-day-2.json"]);
		expect(checkView(JSON.parse(existing["views/opened-per-day-2.json"]!)).ok).toBe(true);
	});
});
