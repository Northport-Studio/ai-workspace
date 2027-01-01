import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ActiveMod, ModSummary } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import { makeHref, needLines, readRegions, slotLabel, slotMods, tabRows, visibleTabs, type SlotElement, type SlotRect } from "./slots.ts";
import type * as InspectModule from "./inspect.svelte.ts";

/*
 * Inspect mode: which parts of the page are slots and what their labels say, the mods in a slot, what a mod needs,
 * the project's tabs as rows, and the state (on and off, Esc, the popover, a switch, tabs hidden for me). The API is
 * faked: each call is kept, and answered from `answers` by its path.
 */

interface Call {
	method: string;
	path: string;
	body?: unknown;
}
const calls: Call[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let Inspect: typeof InspectModule.Inspect;
beforeAll(async () => {
	({ Inspect } = await import("./inspect.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const LIST = "GET /v1/workspaces/{ws}/mods";
const ENABLED = "PUT /v1/workspaces/{ws}/mods/{mod}/enabled";

function summary(id: string, over: Partial<ModSummary> = {}): ModSummary {
	return { id, name: id[0]!.toUpperCase() + id.slice(1), description: "", by: "you", icon: null, version: "1.0.0", source: "local", home: "workspace", projectId: null, on: true, feature: null, foldedInto: null, installs: [], surfaces: [], copiedTo: null, copiedFrom: null, origin: null, openDrafts: 0, problems: [], ...over };
}
function active(id: string, needs: string[] = []): ActiveMod {
	return { id, name: id, needs, views: [], actions: [], ui: [] } as unknown as ActiveMod;
}

const rect = (left: number, top: number, width: number, height: number): SlotRect => ({ left, top, width, height });
function el(attrs: Record<string, string>, box: SlotRect, children: SlotElement[] = []): SlotElement {
	return { getAttribute: (name) => attrs[name] ?? null, getBoundingClientRect: () => box, children };
}
const VIEW = { width: 1440, height: 900 };

describe("the parts of the page that are slots", () => {
	test("a view slot is outlined with its kind and mod; two of the same keep apart", () => {
		const regions = readRegions([el({ "data-slot": "home.card", "data-mod": "running" }, rect(842, 404, 500, 262)), el({ "data-slot": "home.card", "data-mod": "running" }, rect(330, 404, 500, 262))], VIEW);
		expect(regions.map((r) => r.id)).toEqual(["home.card|running|0", "home.card|running|1"]);
		expect(regions[0]).toMatchObject({ kind: "home.card", mod: "running", note: null, rect: rect(842, 404, 500, 262) });
	});

	test("a feature's page has no box of its own (display: contents): its children's together", () => {
		const page = el({ "data-page-view": "insights/page", "data-mod": "insights" }, rect(0, 0, 0, 0), [el({}, rect(240, 50, 600, 400)), el({}, rect(240, 450, 900, 300))]);
		expect(readRegions([page], VIEW)[0]).toMatchObject({ kind: "pane.tab", mod: "insights", rect: rect(240, 50, 900, 700) });
	});

	test("out of sight or too small is left out, and a part half off screen is clipped to it", () => {
		const regions = readRegions([el({ "data-slot": "doc.block" }, rect(0, 1000, 300, 200)), el({ "data-slot": "doc.block" }, rect(0, 0, 0, 0)), el({ "data-slot": "chat.card", "data-mod": "preview" }, rect(-20, 800, 400, 300)), el({ "data-other": "x" }, rect(0, 0, 10, 10))], VIEW);
		expect(regions).toHaveLength(1);
		expect(regions[0]).toMatchObject({ kind: "chat.card", rect: rect(0, 800, 380, 100) });
	});

	test("the tab row says what it holds instead of a mod", () => {
		expect(readRegions([el({ "data-slot": "project.tabs", "data-inspect-note": "8 tabs, 1 from mods" }, rect(704, 98, 730, 44))], VIEW)[0]).toMatchObject({ mod: null, note: "8 tabs, 1 from mods" });
	});

	test("labels name the kind as people say it", () => {
		expect(slotLabel("home.card")).toBe("home widget");
		expect(slotLabel("project.tabs")).toBe("project tabs");
		expect(slotLabel("chat.card")).toBe("chat card");
		expect(slotLabel("something.new")).toBe("something.new");
	});
});

describe("what is in a slot, and what a mod needs", () => {
	test("the mods with a view for the slot, on or off, the one filling it first", () => {
		const mods = [summary("running", { source: "byyard", home: "byyard", surfaces: ["home.card"] }), summary("inbox", { surfaces: ["home.card"], on: false }), summary("payouts", { surfaces: ["project.tab"], home: "org" })];
		expect(slotMods("home.card", "running", mods)).toEqual([
			{ id: "running", name: "Running", source: "By Yard", on: true, filling: true },
			{ id: "inbox", name: "Inbox", source: "Workspace", on: false, filling: false },
		]);
		expect(slotMods("project.tabs", null, mods).map((m) => m.id)).toEqual(["payouts"]);
	});

	test("needs: the mods it builds on (on, off or missing), its keys and sign-ins; hosts are not listed", () => {
		const lines = needLines(["secret: STRIPE_KEY org", "mod: preview", "mod: sheets", "mod: nowhere", "network: api.stripe.com", "oauth: github"], [summary("preview"), summary("sheets", { on: false })], new Set(["preview"]));
		expect(lines).toEqual([
			{ label: "STRIPE_KEY key", ok: true },
			{ label: "Preview mod", ok: true, why: undefined },
			{ label: "Sheets mod", ok: false, why: "is off" },
			{ label: "nowhere mod", ok: false, why: "is not here" },
			{ label: "github sign-in", ok: true },
		]);
	});

	test("+ Add opens Make a mod prefilled", () => {
		expect(makeHref("/acme/w/main", "A home widget that shows deploys", "Deploys")).toBe("/acme/w/main/mods?make=A+home+widget+that+shows+deploys&name=Deploys");
	});
});

describe("the project's tabs", () => {
	const tabs = [
		{ value: "overview", label: "Overview" },
		{ value: "screens", label: "Screens" },
		{ value: "sheet", label: "Sheet" },
		{ value: "mod:payouts/tab", label: "Payouts" },
	];
	const modTabs = [{ value: "mod:payouts/tab", key: "payouts/tab" }];

	test("core tabs, a feature's tab by its mod, a mod's own tab, and a mod that is off here", () => {
		const rows = tabRows(tabs, modTabs, [summary("prototypes", { source: "byyard", home: "byyard" }), summary("payouts", { home: "org", surfaces: ["project.tab"] }), summary("issues", { on: false, surfaces: ["project.tab"] })], new Set(["sheet"]));
		expect(rows.map((r) => [r.label, r.source, r.mod, r.modOn, r.hidden, r.added])).toEqual([
			["Overview", "Core", null, true, false, false],
			["Screens", "Prototypes", "prototypes", true, false, false],
			["Sheet", "canvas", "canvas", true, true, false],
			["Payouts", "Payouts · Org", "payouts", true, false, true],
			["Issues", "Issues · Workspace", "issues", false, false, true],
		]);
	});

	test("a tab hidden for me goes from the row, except the one open", () => {
		expect(visibleTabs(tabs, new Set(["sheet", "screens"]), "screens").map((t) => t.value)).toEqual(["overview", "screens", "mod:payouts/tab"]);
	});
});

describe("Inspect's state", () => {
	function store() {
		const map = new Map<string, string>();
		return { map, store: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } };
	}
	function place(project: string | null = null, mods: ActiveMod[] = []) {
		return { workspaceId: "ws1", base: "/acme/w/main", projectId: () => project, canEdit: () => true, active: () => mods };
	}

	test("⌥I opens it and loads the mods where the person is; Esc closes the popover first, then Inspect", async () => {
		answers[LIST] = { mods: [summary("running", { surfaces: ["home.card"] })] };
		const it = new Inspect(() => null);
		it.setPlace(place("p1"));
		it.toggle();
		expect(it.on).toBe(true);
		await Promise.resolve();
		await Promise.resolve();
		expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/workspaces/{ws}/mods" });
		expect(it.summaries.map((m) => m.id)).toEqual(["running"]);
		it.regions = readRegions([el({ "data-slot": "home.card", "data-mod": "running" }, rect(10, 10, 100, 100))], VIEW);
		it.pick("home.card|running|0");
		expect(it.pickedRegion?.mod).toBe("running");
		it.back();
		expect(it.on).toBe(true);
		expect(it.picked).toBeNull();
		it.back();
		expect(it.on).toBe(false);
		expect(it.regions).toEqual([]);
	});

	test("a switch turns the mod on or off in the open project, or in the workspace outside one", async () => {
		answers[ENABLED] = summary("inbox", { on: false });
		const it = new Inspect(() => null);
		it.summaries = [summary("inbox")];
		const forget = it.setPlace(place("p1"));
		await it.turn("inbox", false);
		expect(calls.at(-1)?.body).toEqual({ scope: "project", scopeId: "p1", enabled: false });
		expect(it.summaries[0]?.on).toBe(false);
		forget();
		it.setPlace(place(null));
		await it.turn("inbox", false);
		expect(calls.at(-1)?.body).toEqual({ scope: "workspace", enabled: false });
		expect(it.busy).toBeNull();
	});

	test("the needs of the filling mod come from what is on", () => {
		const it = new Inspect(() => null);
		it.setPlace(place(null, [active("payouts", ["mod: preview", "secret: STRIPE_KEY"]), active("preview")]));
		expect(it.needsOf("payouts").map((n) => n.label)).toEqual(["preview mod", "STRIPE_KEY key"]);
		expect(it.needsOf("core")).toEqual([]);
		expect(it.nameOf("core")).toBe("Core");
		expect(it.nameOf("payouts")).toBe("payouts");
	});

	test("tabs hidden for me are kept per workspace and read back", () => {
		const { map, store: kept } = store();
		const it = new Inspect(() => kept);
		it.setPlace(place("p1"));
		it.hideTab("sheet", true);
		it.hideTab("screens", true);
		it.hideTab("screens", false);
		expect(JSON.parse(map.get("yard.inspect.hidden-tabs:ws1")!)).toEqual(["sheet"]);
		const again = new Inspect(() => kept);
		again.setPlace(place("p2"));
		expect([...again.hiddenTabs]).toEqual(["sheet"]);
	});

	test("measuring reads the slots under a root, only while on", () => {
		const it = new Inspect(() => null);
		const root = { querySelectorAll: () => [el({ "data-slot": "sidebar.section", "data-mod": "plan" }, rect(8, 60, 220, 140))] } as unknown as ParentNode;
		it.measure(root, VIEW);
		expect(it.regions).toEqual([]);
		it.on = true;
		it.measure(root, VIEW);
		expect(it.regions.map((r) => r.id)).toEqual(["sidebar.section|plan|0"]);
		expect(it.makeHref("x")).toBe("/mods?make=x");
	});
});
