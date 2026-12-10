import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { actionReady, applyQuery, bindArgs, bindValue, chartData, checkView, FRAME_KV_MAX, FRAME_SANDBOX, FRAME_SHELL, fieldOf, formatValue, frameCsp, frameDocument, frameReply, frameShellMessage, interpolate, mayCall, normalizeView, queryParams, readFrameMessage, run } from "./index.ts";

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
		expect(mayCall("feedback", [], "core.task.create")).toBe(true);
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
