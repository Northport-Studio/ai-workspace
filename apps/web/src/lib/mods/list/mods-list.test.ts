import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModSummary } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import { filterMods, foldedPlace, kindChips, levelPill, modIcon, modLevel, onOffCounts, rowSummary, rowSwitch, rowTags, splitSections, whereItShows } from "./mods-list.ts";
import type * as StateModule from "./mods-list.svelte.ts";

/*
 * The Mods page's list: kind chips from the slots mods declare, a row's tags and its one switch (the workspace's, or
 * the person's own over it), the scope and Show what's off, the two sections, and the state turning a mod on or off.
 * The API is faked: each call is kept, and answered from `answers` by its path.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let ModsListState: typeof StateModule.ModsListState;
beforeAll(async () => {
	({ ModsListState } = await import("./mods-list.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

function mod(over: Partial<ModSummary> = {}): ModSummary {
	return { id: "running", name: "Running", description: "", by: "Yard", icon: null, version: "2.4.0", source: "byyard", home: "byyard", projectId: null, on: true, feature: null, foldedInto: null, installs: [], surfaces: [], copiedTo: null, copiedFrom: null, origin: null, openDrafts: 0, problems: [], ...over };
}
const install = (scope: "workspace" | "user" | "org", enabled: boolean) => ({ scope, scopeId: "x", enabled, version: "1", settings: null });

describe("kinds and tags", () => {
	test("chips: All, then only the kinds some mod declares, in the page's order", () => {
		const mods = [mod({ surfaces: ["sidebar.section", "doc.block"] }), mod({ surfaces: ["canvas.block"] }), mod({ surfaces: ["agent.rules"] }), mod()];
		expect(kindChips(mods)).toEqual([
			{ id: "all", label: "All", count: 4 },
			{ id: "navigation", label: "Navigation", count: 1 },
			{ id: "blocks", label: "Blocks", count: 2 },
			{ id: "agents", label: "Agents", count: 1 },
		]);
	});

	test("a folded mod counts in no chip, All included", () => {
		const mods = [mod({ surfaces: ["canvas.block"] }), mod({ id: "tickets", on: false, foldedInto: "items", surfaces: ["canvas.block", "agent.rules"] })];
		expect(kindChips(mods)).toEqual([
			{ id: "all", label: "All", count: 1 },
			{ id: "blocks", label: "Blocks", count: 1 },
		]);
	});

	test("a row shows two tags and how many more; the panel a line per surface", () => {
		const m = mod({ surfaces: ["project.tab", "doc.block", "home.card", "entity.hover", "chat.card"] });
		expect(rowTags(m)).toEqual({ tags: ["item tab", "doc block"], more: 2 });
		expect(whereItShows(mod({ surfaces: ["sidebar.section", "x.unknown"] }))).toEqual([
			{ tag: "navigation", where: "A section in the sidebar" },
			{ tag: "x.unknown", where: "x.unknown" },
		]);
	});

	test("the icon (an unknown one falls back to the puzzle) and the line after the name", () => {
		expect(modIcon(mod({ icon: "github" }))).toBe("github");
		expect(modIcon(mod({ icon: "nope" }))).toBe("puzzle");
		expect(rowSummary(mod({ description: "servers, terminals" }))).toBe("servers, terminals");
		expect(rowSummary(mod({ home: "project", projectId: "c1", description: "payouts" }), "Invoice tool")).toBe("from the Invoice tool project · payouts");
		expect(rowSummary(mod({ by: "you", source: "local", home: "user" }))).toBe("by you");
	});
});

describe("one switch per row", () => {
	test("By Yard's default: the workspace's switch, on; a member who cannot change it switches it for themselves", () => {
		const m = mod();
		expect(modLevel(m)).toBe("workspace");
		expect(rowSwitch(m, true)).toEqual({ scope: "workspace", checked: true });
		expect(levelPill(m)).toBe("Workspace");
		expect(rowSwitch(m, false)).toEqual({ scope: "user", checked: true });
	});

	test("switched for oneself: the person's switch, and the workspace's choice under it", () => {
		const m = mod({ on: false, installs: [install("workspace", true), install("user", false)] });
		expect(modLevel(m)).toBe("user");
		expect(rowSwitch(m, true)).toEqual({ scope: "user", checked: false });
		expect(levelPill(m)).toBe("Me");
	});

	test("the workspace turned it off: the switch is off for it; an org's choice says Org", () => {
		expect(rowSwitch(mod({ on: false, installs: [install("workspace", false)] }), true)).toEqual({ scope: "workspace", checked: false });
		expect(levelPill(mod({ installs: [install("org", true)] }))).toBe("Org");
	});
});

describe("scope, kind and what's off", () => {
	const mods = [
		mod({ id: "a", surfaces: ["sidebar.section"] }),
		mod({ id: "b", on: false, installs: [install("user", false)], surfaces: ["doc.block"] }),
		mod({ id: "c", source: "local", home: "user", surfaces: ["doc.block"] }),
		mod({ id: "d", source: "github", home: "workspace", on: false, installs: [install("workspace", false)] }),
	];
	const ids = (list: ModSummary[]) => list.map((m) => m.id);

	test("filters", () => {
		expect(ids(filterMods(mods, { scope: "all", kind: "all", offOnly: false }))).toEqual(["a", "b", "c", "d"]);
		expect(ids(filterMods(mods, { scope: "shared", kind: "all", offOnly: false }))).toEqual(["a", "d"]);
		expect(ids(filterMods(mods, { scope: "me", kind: "all", offOnly: false }))).toEqual(["b", "c"]);
		expect(ids(filterMods(mods, { scope: "all", kind: "blocks", offOnly: false }))).toEqual(["b", "c"]);
		expect(ids(filterMods(mods, { scope: "all", kind: "all", offOnly: true }))).toEqual(["b", "d"]);
	});

	test("sections and counts", () => {
		const { builtIn, added } = splitSections(mods);
		expect(ids(builtIn)).toEqual(["a", "b"]);
		expect(ids(added)).toEqual(["c", "d"]);
		expect(onOffCounts(mods)).toEqual({ on: 2, off: 2 });
	});

	test("a folded mod has its own section, no switch count, isn't 'off', and links to the app it went to (O35)", () => {
		const withFolded = [...mods, mod({ id: "tickets", on: false, foldedInto: "items" }), mod({ id: "hosting", on: false, foldedInto: "apps" })];
		const { builtIn, added, folded } = splitSections(withFolded);
		expect(ids(builtIn)).toEqual(["a", "b"]);
		expect(ids(added)).toEqual(["c", "d"]);
		expect(ids(folded)).toEqual(["tickets", "hosting"]);
		expect(onOffCounts(withFolded)).toEqual({ on: 2, off: 2 });
		expect(ids(filterMods(withFolded, { scope: "all", kind: "all", offOnly: true }))).toEqual(["b", "d"]);
		expect(foldedPlace("/north/ACME", "items")).toEqual({ label: "Items", href: "/north/ACME/items" });
		expect(foldedPlace("/north/all", "runs")).toEqual({ label: "Runs", href: "/north/all/runs" });
	});
});

describe("the list's state", () => {
	const LIST = "GET /v1/workspaces/{ws}/mods";
	const ENABLE = "PUT /v1/workspaces/{ws}/mods/{mod}/enabled";

	test("a list that does not load says so; one that does is cut after eight built-in mods, and opens the rest", async () => {
		const failed = new ModsListState("ws_1");
		await failed.load();
		expect(failed.error).toBeTruthy();

		answers[LIST] = { mods: Array.from({ length: 11 }, (_, i) => mod({ id: `m${i}` })), pending: [] };
		const list = new ModsListState("ws_1");
		await list.load();
		expect(list.loading).toBe(false);
		expect(list.sections.builtIn).toHaveLength(8);
		expect(list.sections.hidden).toHaveLength(3);
		list.allBuiltIn = true;
		expect(list.sections.builtIn).toHaveLength(11);
		expect(list.find("m3")?.id).toBe("m3");
		expect(list.find(null)).toBeNull();
	});

	test("turning a mod off sends its scope and keeps what comes back", async () => {
		answers[LIST] = { mods: [mod()] };
		const list = new ModsListState("ws_1");
		await list.load();
		answers[ENABLE] = mod({ on: false, installs: [install("workspace", false)] });
		expect(await list.turn(list.mods[0]!, "workspace", false)).toBe(true);
		expect(calls.at(-1)).toEqual({ method: "PUT", path: "/v1/workspaces/{ws}/mods/{mod}/enabled", body: { scope: "workspace", enabled: false } });
		expect(list.mods[0]!.on).toBe(false);
		expect(list.counts).toEqual({ on: 0, off: 1 });
	});
});
