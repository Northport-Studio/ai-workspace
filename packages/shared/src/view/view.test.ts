import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { actionReady, FRAME_ARGS_MAX, FRAME_SDK_VERSION, frameSubmit, readFrameCompose, frameChange, frameTheme, frameTokenCss, inlineFrameFile, modFrames, applyQuery, bindArgs, bindValue, chartData, checkView, FRAME_KV_MAX, FRAME_SANDBOX, FRAME_SHELL, fieldOf, formatValue, frameCsp, frameDocument, frameReply, frameShellMessage, interpolate, mayCall, formArgs, normalizeView, queryParams, readFrameMessage, run } from "./index.ts";

const issue = (id: string, title: string, state: string, due: string | null, level = "low") => ({ id: `jira.issue:${id}`, kind: "jira.issue", components: { Title: { data: { text: title } }, Status: { data: { state } }, ...(due ? { Due: { data: { on: due } } } : {}), "jira.Priority": { data: { level } } } });
const issues = [issue("a", "Refunds fail", "todo", "2026-12-20", "high"), issue("b", "Slow export", "doing", "2026-12-10"), issue("c", "Old bug", "done", null)];

describe("expressions", () => {
	test("paths read an entity's component data by type", () => {
		const row = { id: "checklist.item:ent_1", kind: "checklist.item", components: { Status: { data: { state: "done" } }, Title: { data: { text: "Tests" } } } };
		expect(run("$row.Status.state", { $row: row })).toBe("done");
		expect(run("count(where(all, 'Status.state', 'done'))", { all: [row, { ...row, components: {} }] })).toBe(1);
		expect(run("$row.id", { $row: row })).toBe("checklist.item:ent_1");
		expect(run("$row.components.constructor", { $row: row })).toBeUndefined();
	});

	test("paths, comparisons, logic and functions", () => {
		const scope = { issues, $selection: [issues[0]], n: 3, name: "Mia" };
		expect(run("len(issues) > 2 && $selection.length == 1", scope)).toBe(true);
		expect(run("n * 2 + 1", scope)).toBe(7);
		expect(run('n >= 3 ? "many" : "few"', scope)).toBe("many");
		expect(run('count(pluck(issues, "kind"), null)', scope)).toBe(3);
		expect(run("sum(rows, 'amount')", { rows: [{ amount: 2 }, { amount: "3" }] })).toBe(5);
		expect(interpolate("Hi {{ name }}, {{ len(issues) }} open", scope)).toBe("Hi Mia, 3 open");
	});

	test("union adds items once, and skips nothing given", () => {
		expect(run('union(tags, "project:p1")', { tags: ["clip", "project:p1"] })).toEqual(["clip", "project:p1"]);
		expect(run('union(missing, "outdated")', {})).toEqual(["outdated"]);
		expect(run("split(takes)", { takes: "a.wav, b.wav," })).toEqual(["a.wav", "b.wav"]);
	});

	test("cannot reach outside the scope", () => {
		for (const expression of ["constructor", "x.__proto__", "toString()", "x.constructor.constructor", "1 +", "a; b"]) expect(run(expression, { x: {} })).toBeUndefined();
	});

	test("formats", () => {
		expect(formatValue(1284.5, "money:EUR")).toBe("€1,284.50");
		expect(formatValue(0.425, "percent")).toBe("42.5%");
		expect(formatValue(1536, "bytes")).toBe("1.5 KB");
		expect(formatValue("2026-12-05T12:00:00Z", "relative", new Date("2026-12-06T12:00:00Z"))).toBe("yesterday");
	});
});

describe("views", () => {
	test("the short form becomes the long form, checked", () => {
		const view = normalizeView({
			title: "Tasks from Jira",
			slot: ["sidebar.section", "project.tab"],
			data: { issues: { query: { kind: "jira.issue", where: { "Status.state": ["todo", "doing"] }, sort: "-Due.on" } } },
			body: [{ toolbar: [{ button: { label: "Start a project", action: "core.project.create", with: { from: "$selection" }, needs: "selection" } }] }, { table: { rows: "issues", select: "multi", columns: [{ field: "Title.text", link: "entity" }, { field: "Status", as: "status" }] } }, { text: "{{ len(issues) }} open", when: "len(issues) > 0" }],
		});
		expect(view.slots).toEqual(["sidebar.section", "project.tab"]);
		expect(view.body[0]).toMatchObject({ type: "toolbar", children: [{ type: "button", label: "Start a project" }] });
		expect(view.body[2]).toEqual({ type: "text", text: "{{ len(issues) }} open", when: "len(issues) > 0" });
	});

	test("a mistake says where it is", () => {
		const bad = (body: unknown[]) => checkView({ title: "x", slot: "home.card", body });
		expect(bad([{ tabel: {} }])).toMatchObject({ ok: false, path: "body.0" });
		expect(bad([{ table: { rows: "x", columns: [] } }])).toMatchObject({ ok: false, path: "body.0.table.columns" });
		expect(bad([{ table: { rows: "x", columns: [{ field: "kind", labels: { "studio.clip": "Clip" } }] } }])).toMatchObject({ ok: true });
		expect(bad([{ table: { rows: "x", columns: [{ field: "kind", labels: { "studio.clip": 3 } }] } }])).toMatchObject({ ok: false });
		expect(bad([{ text: { text: "x", colour: "#f00" } }])).toMatchObject({ ok: false, path: "body.0.text" });
		expect(bad([{ text: "hi", badge: "x" }])).toMatchObject({ ok: false });
		expect(bad([{ divider: [{ text: "x" }] }])).toMatchObject({ ok: false, message: expect.stringContaining("holds no elements") });
		expect(checkView({ title: "x", slot: "nowhere", body: [] })).toMatchObject({ ok: false, path: "slot" });
	});
});

describe("bindings", () => {
	test("fields of entities, a mod's component included", () => {
		expect(fieldOf(issues[0], "Title.text")).toBe("Refunds fail");
		expect(fieldOf(issues[0], "Status")).toEqual({ state: "todo" });
		expect(fieldOf(issues[0], "jira.Priority.level")).toBe("high");
		expect(fieldOf({ amount: 3 }, "amount")).toBe(3);
	});

	test("queries go to the server where they can and are finished here", () => {
		const q = { kind: "jira.issue", where: { "Status.state": ["todo", "doing"], "jira.Priority.level": "$level" }, sort: "-Due.on" };
		expect(queryParams(q, { $level: "high" }).toString()).toBe("kind=jira.issue&where=jira.Priority.level%3Ahigh&limit=100");
		expect(applyQuery(issues, { where: { "Status.state": ["todo", "doing"] }, sort: "-Due.on" }).map((i) => i.id)).toEqual(["jira.issue:a", "jira.issue:b"]);
		expect(applyQuery(issues, { sort: "Due.on" }).map((i) => i.id)).toEqual(["jira.issue:b", "jira.issue:a", "jira.issue:c"]);
	});

	test("a filter's picks narrow a query here; nothing picked filters nothing", () => {
		const q = { kind: "jira.issue", where: { "Status.state": "$prefs.status" } };
		expect(queryParams(q, { $prefs: { status: ["todo", "done"] } }).get("where")).toBeNull();
		expect(queryParams(q, { $prefs: { status: "todo" } }).get("where")).toBe("Status.state:todo");
		expect(applyQuery(issues, q, { $prefs: { status: ["todo", "done"] } }).map((i) => i.id)).toEqual(["jira.issue:a", "jira.issue:c"]);
		expect(applyQuery(issues, q, { $prefs: { status: [] } })).toHaveLength(3);
		expect(applyQuery(issues, q, {})).toHaveLength(3);
	});

	test("a form sends its fields' values with the submit action's own arguments", () => {
		const scope = { $project: { id: "ctr_1" } };
		expect(formArgs({ with: { project: "$project.id" } }, { title: "Write the tests" }, scope)).toEqual({ title: "Write the tests", project: "ctr_1" });
		expect(formArgs({}, { title: "A" }, scope)).toEqual({ title: "A" });
		expect(formArgs({ with: { name: "$form.title", project: "$project.id" } }, { title: "B" }, scope)).toEqual({ title: "B", name: "B", project: "ctr_1" });
	});

	test("an action's arguments are bound, and it waits for what it needs", () => {
		const scope = { $selection: [issues[0]], $project: { id: "ctr_1" }, title: "X" };
		expect(bindArgs({ from: "$selection", project: "$project.id", name: "Fix {{ title }}", fixed: 3 }, scope)).toEqual({ from: [issues[0]], project: "ctr_1", name: "Fix X", fixed: 3 });
		expect(bindValue("Open", scope)).toBe("Open");
		const mapped = { $statuses: { "In Review": "Ready to push" }, s: "In Review", t: "Blocked" };
		expect(bindValue("{{ default(get($statuses, s), s) }}", mapped)).toBe("Ready to push");
		expect(bindValue("{{ default(get($statuses, t), t) }}", mapped)).toBe("Blocked");
		expect(bindValue("{{ default(get($none, t), t) }}", mapped)).toBe("Blocked");
		expect(actionReady({ needs: "selection" }, scope)).toBe(true);
		expect(actionReady({ needs: "selection" }, { $selection: [] })).toBe(false);
		expect(mayCall("feedback", ["plan.task.create"], "plan.task.create")).toBe(true);
		expect(mayCall("feedback", [], "jira.issue.create")).toBe(false);
		expect(mayCall("feedback", [], "core.entity.create")).toBe(true);
		expect(mayCall("feedback", [], "core.task.create")).toBe(false);
		expect(mayCall("feedback", [], "open:$entity")).toBe(true);
	});

	test("chart data from rows", () => {
		expect(chartData([{ day: "Mon", n: 2, m: "x" }, { day: "Tue", n: "5", m: 1 }], "day", ["n", "m"])).toEqual({ labels: ["Mon", "Tue"], series: [{ name: "n", values: [2, 5] }, { name: "m", values: [null, 1] }] });
	});
});

describe("custom elements", () => {
	test("run sandboxed: opaque origin, no network, only their own messages", () => {
		expect(FRAME_SANDBOX).not.toContain("allow-same-origin");
		const csp = frameCsp("https://mods.yard.test");
		expect(csp).toContain("connect-src 'none'");
		expect(csp).toContain("default-src 'none'");
		const doc = frameDocument({ scriptUrl: 'x.js" onload="alert(1)', assetOrigin: null, theme: "dark" });
		expect(doc).not.toContain('onload="alert');
		expect(readFrameMessage({ yard: 1, type: "call", action: "jira.move", with: { to: "done" } })).toEqual({ type: "call", action: "jira.move", with: { to: "done" } });
		expect(readFrameMessage({ yard: 1, type: "eval", code: "x" })).toBeNull();
		expect(readFrameMessage({ type: "call", action: "x" })).toBeNull();
	});

	test("keep values in their mod's cache by message: only get and set, a known scope, a key and plain JSON of a bounded size", () => {
		expect(readFrameMessage({ yard: 1, type: "kv", id: 1, op: "get", key: "board.zoom", scope: "member" })).toEqual({ type: "kv", id: 1, op: "get", key: "board.zoom", scope: "member", value: null });
		expect(readFrameMessage({ yard: 1, type: "kv", id: 2, op: "set", key: "k", scope: "project", value: { a: [1, 2] } })).toEqual({ type: "kv", id: 2, op: "set", key: "k", scope: "project", value: { a: [1, 2] } });
		expect(readFrameMessage({ yard: 1, type: "kv", id: 3, op: "delete", key: "k", scope: "member" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "kv", id: 3, op: "get", key: "k", scope: "everyone" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "kv", id: "3", op: "get", key: "k", scope: "member" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "kv", id: 4, op: "get", key: "", scope: "member" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "kv", id: 5, op: "set", key: "k", scope: "member", value: "x".repeat(FRAME_KV_MAX) })).toBeNull();
		expect(frameReply(7, { ok: true, value: { at: new Date(0) } })).toEqual({ yard: 1, type: "reply", id: 7, ok: true, value: { at: "1970-01-01T00:00:00.000Z" } });
		expect(frameReply(8, { ok: false, error: "nope" })).toEqual({ yard: 1, type: "reply", id: 8, ok: false, error: "nope" });
	});

	test("start, pick, attach and doc messages: only the shapes the host knows, bounded", () => {
		expect(readFrameMessage({ yard: 1, type: "start", id: 1, draft: { text: "Fix it", refs: ["doc:doc_1", "doc:doc_1", "no key", 4], agent: { provider: "claude-code", model: "opus", runnerId: "run_1" }, flow: "spec", task: "task:t_1" } })).toEqual({
			type: "start",
			id: 1,
			draft: { text: "Fix it", refs: ["doc:doc_1"], agent: { provider: "claude-code", model: "opus", runnerId: "run_1" }, flow: "spec", task: "t_1" },
		});
		expect(readFrameMessage({ yard: 1, type: "start", id: 2, draft: { flow: "later", task: "../x" } })).toEqual({ type: "start", id: 2, draft: { text: "", refs: [], agent: null, flow: null, task: null } });
		expect(readFrameMessage({ yard: 1, type: "start", draft: {} })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "pick", id: 3, opts: { title: "Context" } })).toEqual({ type: "pick", id: 3, opts: { title: "Context" } });
		const file = new Blob(["hi"], { type: "text/plain" });
		expect(readFrameMessage({ yard: 1, type: "attach", id: 4, file, name: "../a/b.txt" })).toEqual({ type: "attach", id: 4, file, name: "..ab.txt" });
		expect(readFrameMessage({ yard: 1, type: "attach", id: 5, file: "not a file", name: "a" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "doc", id: 6, task: "task:t_1", rect: { x: 1, y: 2, w: 300, h: 40 } })).toEqual({ type: "doc", id: 6, task: "t_1", rect: { x: 1, y: 2, w: 300, h: 40 } });
		expect(readFrameMessage({ yard: 1, type: "doc", id: 7, task: "t 1", rect: { x: 1, y: 2, w: 3, h: 4 } })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "doc", id: 8, task: "t_1", rect: { x: "1", y: 2, w: 3, h: 4 } })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "docrect", task: "t_1", rect: null })).toEqual({ type: "docrect", task: "t_1", rect: null });
		expect(readFrameMessage({ yard: 1, type: "dropped", id: 9, drop: { items: "[]", uris: 4, text: "x".repeat(200_000) } })).toEqual({ type: "dropped", id: 9, drop: { items: "[]", uris: "", text: "x".repeat(200_000) } });
		expect(readFrameMessage({ yard: 1, type: "dropped", id: 9, drop: { items: "x".repeat(200_000), uris: "x".repeat(200_000), text: "x".repeat(200_000) } })).not.toBeNull();
		expect(readFrameMessage({ yard: 1, type: "dropped", id: 9, drop: { items: "x".repeat(700_000) } })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "dropped", id: 10, drop: "nope" })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "docrect", task: "t_1", rect: { x: 0, y: 0, w: 99_999, h: 10 } })).toEqual({ type: "docrect", task: "t_1", rect: { x: 0, y: 0, w: 20_000, h: 10 } });
	});

	test("a reply box over a frame's element names its project; its rect messages go under reply:<project>", () => {
		const rect = { x: 0, y: 10, w: 400, h: 80 };
		expect(readFrameMessage({ yard: 1, type: "replybox", id: 3, project: "project:c_1", opts: { to: "Claude Code · Opus 5.5" }, rect })).toEqual({ type: "replybox", id: 3, project: "c_1", key: "reply:c_1", opts: { to: "Claude Code · Opus 5.5", placeholder: null }, rect });
		expect(readFrameMessage({ yard: 1, type: "replybox", id: 3, project: "c 1", opts: {}, rect })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "replybox", id: 3, project: "c_1", opts: "x", rect })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "replybox", id: 3, project: "c_1", opts: { to: "x".repeat(500) }, rect })).toEqual({ type: "replybox", id: 3, project: "c_1", key: "reply:c_1", opts: { to: null, placeholder: null }, rect });
		expect(readFrameMessage({ yard: 1, type: "docrect", task: "reply:c_1", rect: null })).toEqual({ type: "docrect", task: "reply:c_1", rect: null });
		// A doc is a task's only.
		expect(readFrameMessage({ yard: 1, type: "doc", id: 4, task: "reply:c_1", rect })).toBeNull();
	});

	test("the bridge asks for a value by message and resolves with the parent's reply", async () => {
		const doc = frameDocument({ html: "", assetOrigin: null, theme: "light" });
		const script = /<script>([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";
		const sent: { id: number; op: string; key: string; scope: string; value: unknown }[] = [];
		const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
		const parent = { postMessage: (m: { type: string }) => m.type === "kv" && sent.push(m as never) };
		const win: { yard?: { kv: { get: (k: string, s?: string) => Promise<unknown>; set: (k: string, v: unknown) => Promise<unknown> } } } = {};
		new Function("window", "parent", "addEventListener", "document", script)(win, parent, (_t: string, f: (e: { source: unknown; data: unknown }) => void) => listeners.push(f), { documentElement: { scrollHeight: 10 } });
		const reading = win.yard!.kv.get("zoom", "project");
		const writing = win.yard!.kv.set("zoom", 2);
		expect(sent.map(({ op, key, scope, value }) => ({ op, key, scope, value }))).toEqual([
			{ op: "get", key: "zoom", scope: "project", value: null },
			{ op: "set", key: "zoom", scope: "member", value: 2 },
		]);
		// A reply from anyone but the parent is ignored.
		for (const f of listeners) f({ source: {}, data: frameReply(sent[0]!.id, { ok: true, value: 99 }) });
		for (const f of listeners) f({ source: parent, data: frameReply(sent[0]!.id, { ok: true, value: 1.5 }) });
		for (const f of listeners) f({ source: parent, data: frameReply(sent[1]!.id, { ok: false, error: "Only org admins" }) });
		expect(await reading).toBe(1.5);
		await expect(writing).rejects.toThrow("Only org admins");
	});
});

describe("frame shell", () => {
	const shellFile = join(import.meta.dir, "..", "..", "..", "..", "apps", "web", "static", ...FRAME_SHELL.split("/").filter(Boolean));
	const shellScript = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(shellFile, "utf8"))?.[1] ?? "";

	/** Runs the shell's script against a stand-in window: its origin, its parent, and what it writes. */
	function runShell(origin: string, framed = true) {
		const parent = { origin, sent: [] as unknown[], postMessage(m: unknown) { this.sent.push(m); } };
		const self = framed ? { origin } : parent;
		const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
		const written: string[] = [];
		const document = { open() {}, write: (h: string) => written.push(h), close() {} };
		new Function("self", "parent", "addEventListener", "removeEventListener", "document", shellScript)(
			self,
			framed ? parent : self,
			(_: string, f: (e: { source: unknown; data: unknown }) => void) => listeners.push(f),
			(_: string, f: (e: { source: unknown; data: unknown }) => void) => listeners.splice(listeners.indexOf(f), 1),
			document,
		);
		const post = (source: unknown, data: unknown) => [...listeners].forEach((f) => f({ source, data }));
		return { parent, written, post };
	}

	test("sandboxed, the shell asks its parent and writes only the parent's document, once", () => {
		expect(readFrameMessage({ yard: 1, type: "shell" })).toEqual({ type: "shell" });
		expect(frameShellMessage("<p>x</p>")).toEqual({ yard: 1, type: "document", html: "<p>x</p>" });
		const shell = runShell("null");
		expect(shell.parent.sent).toEqual([{ yard: 1, type: "shell" }]);
		shell.post({}, frameShellMessage("<p>evil</p>"));
		shell.post(shell.parent, { yard: 1, type: "document", html: 42 });
		expect(shell.written).toEqual([]);
		const doc = frameDocument({ html: "<p>hi</p>", assetOrigin: null, theme: "light" });
		shell.post(shell.parent, frameShellMessage(doc));
		shell.post(shell.parent, frameShellMessage("<p>again</p>"));
		expect(shell.written).toEqual([doc]);
	});

	test("outside a sandbox, or opened on its own, the shell does nothing", () => {
		const sameOrigin = runShell("https://yard.test");
		expect(sameOrigin.parent.sent).toEqual([]);
		sameOrigin.post(sameOrigin.parent, frameShellMessage("<script>steal()</script>"));
		expect(sameOrigin.written).toEqual([]);
		expect(runShell("null", false).parent.sent).toEqual([]);
	});
});

describe("frames from mod files (SDK v2)", () => {
	const files = {
		"frames/board.html": `<!doctype html><html><head><title>Board</title><link rel="stylesheet" href="board.css"><link rel="stylesheet" href="https://evil.example/x.css"></head><body><div id="b"></div><script src="./board.js"></script><script src="https://evil.example/x.js"></script></body></html>`,
		"frames/board.js": `document.getElementById("b").textContent = "</script>";`,
		"frames/board.css": `#b{color:var(--text)}`,
		"lone.js": "yard.on('data', () => {})",
	};

	test("an html file is inlined with the mod's own script and stylesheet, nothing from outside", () => {
		const html = inlineFrameFile(files, "frames/board.html")!;
		expect(html).toContain("<style>#b{color:var(--text)}</style>");
		expect(html).toContain('<script>document.getElementById("b").textContent = "<\\/script>";</script>');
		expect(html).not.toContain("evil.example");
		expect(html).not.toContain("<title>");
		expect(html).not.toContain("<html");
		expect(inlineFrameFile(files, "./lone.js")).toBe("<script>yard.on('data', () => {})</script>");
		expect(inlineFrameFile(files, "../outside.html")).toBeNull();
		expect(inlineFrameFile(files, "missing.html")).toBeNull();
	});

	test("modFrames collects every frame the views name", () => {
		const views = [{ view: { root: { stack: [{ frame: { src: "frames/board.html", fill: true } }, { frame: { src: "nope.html" } }] } } }];
		expect(Object.keys(modFrames(files, views))).toEqual(["frames/board.html"]);
		// The checked shape too (what the API hands it): `{ type: "frame", src }`.
		expect(Object.keys(modFrames(files, [{ view: normalizeView({ id: "page", title: "Board", slot: "pane.tab", body: [{ frame: { src: "frames/board.html" } }] }) }]))).toEqual(["frames/board.html"]);
	});

	test("theme tokens: only known names and plain values", () => {
		const css = frameTokenCss({ text: "#111", accent: "oklch(0.6 0.1 200)", bogus: "red", surface: "red;}body{display:none" });
		expect(css).toContain("--text:#111");
		expect(css).toContain("--accent:oklch(0.6 0.1 200)");
		expect(css).not.toContain("bogus");
		expect(css).not.toContain("display:none");
		const doc = frameDocument({ html: "<p>x</p>", assetOrigin: null, theme: "dark", tokens: { text: "#eee" }, me: { id: "usr_1", name: "Ada" } });
		expect(doc.indexOf("<script>")).toBeLessThan(doc.indexOf('<style id="yard-tokens">'));
		expect(doc).toContain("--text:#eee");
		expect(frameTheme("light", { text: "#000" })).toEqual({ yard: 1, type: "theme", payload: { theme: "light", css: ":root{--text:#000}" } });
	});

	test("the v2 messages are checked", () => {
		expect(readFrameMessage({ yard: 1, type: "call", id: 4, action: "core.task.create", with: { title: "x" } })).toEqual({ type: "call", id: 4, action: "core.task.create", with: { title: "x" } });
		expect(readFrameMessage({ yard: 1, type: "call", id: 4, action: "a.b", with: { big: "x".repeat(FRAME_ARGS_MAX) } })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "query", id: 1, kind: "task", opts: { where: { "Review.state": "done" }, limit: 9999 } })).toMatchObject({ type: "query", id: 1, kind: "task", opts: { where: { "Review.state": "done" }, limit: 500 } });
		expect(readFrameMessage({ yard: 1, type: "query", id: 1, kind: "Bad Kind!", opts: {} })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "watch", id: 2, kind: "project" })).toEqual({ type: "watch", id: 2, kind: "project" });
		expect(readFrameMessage({ yard: 1, type: "unwatch", id: 2 })).toEqual({ type: "unwatch", id: 2 });
		expect(readFrameMessage({ yard: 1, type: "open", href: "/w/x/tickets" })).toEqual({ type: "open", href: "/w/x/tickets" });
		for (const href of ["//evil.example", "https://evil.example", "javascript:alert(1)"]) expect(readFrameMessage({ yard: 1, type: "open", href })).toBeNull();
	});

	test("the v2 bridge: call resolves with the result, query, watch and its changes, theme swaps tokens", async () => {
		const doc = frameDocument({ html: "", assetOrigin: null, theme: "light", me: { id: "usr_1", name: "Ada" } });
		const script = /<script>([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";
		const sent: Record<string, unknown>[] = [];
		const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
		const parent = { postMessage: (m: Record<string, unknown>) => sent.push(m) };
		const tokens = { textContent: "" };
		const attrs: Record<string, string> = {};
		type Yard = { version: number; me: { name: string }; theme: string; call: (a: string, w?: unknown) => Promise<unknown>; query: (k: string, o?: unknown) => Promise<unknown>; watch: (k: string, f: (c: unknown) => void) => () => void; open: (h: string) => void };
		const win: { yard?: Yard } = {};
		const document = { documentElement: { scrollHeight: 10, setAttribute: (k: string, v: string) => (attrs[k] = v) }, getElementById: () => tokens };
		new Function("window", "parent", "addEventListener", "document", script)(win, parent, (t: string, f: (e: { source: unknown; data: unknown }) => void) => t === "message" && listeners.push(f), document);
		const yard = win.yard!;
		expect(yard.version).toBe(FRAME_SDK_VERSION);
		expect(yard.me.name).toBe("Ada");
		const deliver = (data: unknown) => listeners.forEach((f) => f({ source: parent, data }));

		const calling = yard.call("tickets.add", { title: "x" });
		const call = sent.find((m) => m.type === "call")!;
		expect(call).toMatchObject({ yard: 1, type: "call", action: "tickets.add", with: { title: "x" } });
		deliver(frameReply(call.id as number, { ok: true, value: { id: "task:t1" } }));
		expect(await calling).toEqual({ id: "task:t1" });

		const querying = yard.query("task", { where: { "Agent.whenFree": true } });
		const query = sent.find((m) => m.type === "query")!;
		deliver(frameReply(query.id as number, { ok: true, value: [{ id: "task:t1" }] }));
		expect(await querying).toEqual([{ id: "task:t1" }]);

		const seen: unknown[] = [];
		const stop = yard.watch("project", (c) => seen.push(c));
		const watch = sent.find((m) => m.type === "watch")!;
		deliver(frameChange(watch.id as number, { kind: "project" }));
		stop();
		deliver(frameChange(watch.id as number, { kind: "project" }));
		expect(seen).toEqual([{ kind: "project" }]);
		expect(sent.at(-1)).toEqual({ yard: 1, type: "unwatch", id: watch.id });

		yard.open("/w/x/tickets");
		expect(sent.at(-1)).toEqual({ yard: 1, type: "open", href: "/w/x/tickets" });

		deliver(frameTheme("dark", { text: "#eee" }));
		expect(yard.theme).toBe("dark");
		expect(attrs["data-theme"]).toBe("dark");
		expect(tokens.textContent).toBe(":root{--text:#eee}");
	});
});

describe("frame compose (SDK v3)", () => {
	const bridgeOf = () => {
		const doc = frameDocument({ html: "", assetOrigin: null, theme: "light" });
		const script = /<script>([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";
		const sent: Record<string, unknown>[] = [];
		const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
		const parent = { postMessage: (m: Record<string, unknown>) => sent.push(m) };
		type Yard = { compose: (spec: unknown, f?: (v: unknown) => unknown) => Promise<unknown> };
		const win: { yard?: Yard } = {};
		const document = { documentElement: { scrollHeight: 10, setAttribute: () => {} }, getElementById: () => null };
		new Function("window", "parent", "addEventListener", "document", script)(win, parent, (t: string, f: (e: { source: unknown; data: unknown }) => void) => t === "message" && listeners.push(f), document);
		const deliver = (data: unknown) => listeners.forEach((f) => f({ source: parent, data }));
		const answered = async (id: unknown) => {
			for (let i = 0; i < 20; i++) {
				const found = sent.find((m) => m.type === "submitted" && m.id === id);
				if (found) {
					sent.splice(sent.indexOf(found), 1);
					return found;
				}
				await Promise.resolve();
			}
			throw new Error("no answer");
		};
		return { yard: win.yard!, sent, deliver, answered };
	};

	test("a spec is read bounded, with only the fields it knows", () => {
		const spec = readFrameCompose({
			heading: "New ticket",
			submit: "Add ticket",
			title: { placeholder: "What needs doing?", value: "x".repeat(400) },
			body: true,
			fields: [
				{ name: "agent", label: "Hand to", type: "select", value: "nope", options: [{ value: "", label: "Nobody" }, { value: "a:1", label: "Ada", group: "Agents" }, { label: "no value" }] },
				{ name: "start", type: "choice", value: "now", options: [{ value: "later", label: "Later" }, { value: "now", label: "Now" }] },
				{ name: "draft", label: "Draft", type: "toggle", value: true },
				{ name: "agent", type: "toggle" },
				{ name: "bad name!", type: "toggle" },
				{ name: "x", type: "file" },
			],
		})!;
		expect(spec.heading).toBe("New ticket");
		expect(spec.title?.value.length).toBe(300);
		expect(spec.body).toEqual({ label: "Details", placeholder: "", value: "" });
		expect(spec.fields.map((f) => f.name)).toEqual(["agent", "start", "draft"]);
		expect(spec.fields[0]).toMatchObject({ value: "", options: [{ value: "" }, { value: "a:1", group: "Agents" }] });
		expect(spec.fields[1]).toMatchObject({ label: "start", value: "now" });
		expect(readFrameCompose({})).toEqual({ heading: "Write", submit: "Done", title: null, body: null, fields: [] });
		expect(readFrameCompose("x")).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "compose", id: 3, spec: { body: { value: "y".repeat(FRAME_ARGS_MAX) } } })).toMatchObject({ type: "compose", id: 3 });
		expect(readFrameMessage({ yard: 1, type: "submitted", id: 3, error: "" })).toEqual({ type: "submitted", id: 3, error: null });
	});

	test("compose: onsubmit's error goes back to the sidebar, nothing closes it, the promise has the values", async () => {
		const { yard, sent, deliver, answered } = bridgeOf();
		let tries = 0;
		const done = yard.compose({ heading: "New ticket" }, (v) => {
			tries++;
			if (tries === 1) return "Give the ticket a title.";
			if (tries === 2) throw new Error("No agent.");
			expect(v).toEqual({ title: "x", body: "", fields: {} });
		});
		const ask = sent.find((m) => m.type === "compose")!;
		expect(ask).toMatchObject({ yard: 1, type: "compose", spec: { heading: "New ticket" } });
		const values = { title: "x", body: "", fields: {} };
		deliver(frameSubmit(ask.id as number, values));
		expect((await answered(ask.id)).error).toBe("Give the ticket a title.");
		deliver(frameSubmit(ask.id as number, values));
		expect((await answered(ask.id)).error).toBe("No agent.");
		deliver(frameSubmit(ask.id as number, values));
		expect((await answered(ask.id)).error).toBeNull();
		deliver(frameReply(ask.id as number, { ok: true, value: values }));
		expect(await done).toEqual(values);
		// Once it closed, a late submit finds no handler and closes nothing.
		deliver(frameSubmit(ask.id as number, values));
		expect((await answered(ask.id)).error).toBeNull();
	});
});

describe("frame project and image (SDK v4)", () => {
	test("a frame names a project by id or entity id, and a picture by a path inside it", () => {
		expect(readFrameMessage({ yard: 1, type: "project", id: 3, project: "project:c_1" })).toEqual({ type: "project", id: 3, project: "c_1" });
		expect(readFrameMessage({ yard: 1, type: "project", id: 3, project: "c_1" })).toEqual({ type: "project", id: 3, project: "c_1" });
		expect(readFrameMessage({ yard: 1, type: "image", id: 4, project: "c_1", path: ".yard/screenshots/board.png" })).toEqual({ type: "image", id: 4, project: "c_1", path: ".yard/screenshots/board.png" });
		for (const project of ["", "task:t1", "c 1", "../x", 7]) expect(readFrameMessage({ yard: 1, type: "project", id: 3, project })).toBeNull();
		for (const path of ["", "/etc/passwd", "../other/x.png", ".yard/../../x.png", 1]) expect(readFrameMessage({ yard: 1, type: "image", id: 4, project: "c_1", path })).toBeNull();
		expect(readFrameMessage({ yard: 1, type: "project", project: "c_1" })).toBeNull();
	});

	test("the bridge asks for a project and a picture and resolves with the answers", async () => {
		const doc = frameDocument({ html: "", assetOrigin: null, theme: "light" });
		const script = /<script>([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";
		const sent: Record<string, unknown>[] = [];
		const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
		const parent = { postMessage: (m: Record<string, unknown>) => sent.push(m) };
		type Yard = { version: number; project: (id: string) => Promise<unknown>; image: (project: string, path: string) => Promise<unknown> };
		const win: { yard?: Yard } = {};
		const document = { documentElement: { scrollHeight: 10, setAttribute: () => {} }, getElementById: () => null };
		new Function("window", "parent", "addEventListener", "document", script)(win, parent, (t: string, f: (e: { source: unknown; data: unknown }) => void) => t === "message" && listeners.push(f), document);
		const yard = win.yard!;
		const deliver = (data: unknown) => listeners.forEach((f) => f({ source: parent, data }));
		expect(yard.version).toBe(FRAME_SDK_VERSION);

		const reading = yard.project("project:c_1");
		const ask = sent.find((m) => m.type === "project")!;
		expect(readFrameMessage(ask)).toEqual({ type: "project", id: ask.id as number, project: "c_1" });
		deliver(frameReply(ask.id as number, { ok: true, value: { id: "c_1", screenshots: [".yard/screenshots/a.png"] } }));
		expect(await reading).toEqual({ id: "c_1", screenshots: [".yard/screenshots/a.png"] });

		const loading = yard.image("project:c_1", ".yard/screenshots/a.png");
		const img = sent.find((m) => m.type === "image")!;
		expect(readFrameMessage(img)).toEqual({ type: "image", id: img.id as number, project: "c_1", path: ".yard/screenshots/a.png" });
		deliver(frameReply(img.id as number, { ok: false, error: "That picture is not there anymore." }));
		await expect(loading).rejects.toThrow("That picture is not there anymore.");
	});
});
