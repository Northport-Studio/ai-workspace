// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ActiveMod, ModNavRow } from "@yard/shared/contract";
import { atPage, badgeText, countBadges, modulesUsed, navKey, navRows, placeRows, viewKey, withPlacement } from "./mod-nav.ts";

const row = (fields: Record<string, unknown>) => ModNavRow.parse({ label: "Row", page: "/row", ...fields });
const mod = (id: string, nav: ModNavRow[], extra: Record<string, unknown> = {}) => ActiveMod.parse({ id, name: id, version: "1.0.0", needs: [], kinds: [], actions: [], views: [], elements: [], nav, ...extra });

describe("navRows", () => {
	test("rows come in order, then by label, with their address under the workspace", () => {
		const rows = navRows([mod("plan", [row({ id: "plan", label: "Plan", order: 20 }), row({ id: "calendar", label: "Calendar", order: 10 })]), mod("a", [row({ id: "b", label: "B", order: 20 })])], "/o/w/ws", null);
		expect(rows.map((one) => one.key)).toEqual(["plan/calendar", "a/b", "plan/plan"]);
		expect(rows[0]!.href).toBe("/o/w/ws/row");
	});

	test("a copy beside its original keeps its rows, under keys of its own", () => {
		const rows = navRows([mod("studio", [row({ id: "studio" })]), mod("my-studio", [row({ id: "studio" })])], "", null);
		expect(rows.map((one) => one.id)).toEqual(["studio", "my-studio/studio"]);
	});

	test("the row of the page the person is at, or under, is current", () => {
		const [at] = navRows([mod("m", [row({ id: "r", page: "/apps?tab=all" })])], "", "/apps/123");
		expect(at!.current).toBe(true);
		expect(atPage("/apps", "/apps-old")).toBe(false);
		expect(atPage("/apps", null)).toBe(false);
	});

	test("an icon Yard does not know falls back to the mod's, then a puzzle", () => {
		const [own, ofMod, none] = navRows([mod("x", [row({ id: "a", icon: "calendar", order: 1 }), row({ id: "b", icon: "nope", order: 2 })], { icon: "activity" }), mod("y", [row({ id: "c", order: 3 })])], "", null);
		expect([own!.icon, ofMod!.icon, none!.icon]).toEqual(["calendar", "activity", "puzzle"]);
	});

	test("a row has the badge its mod set for it", () => {
		const [one] = navRows([mod("feedback", [row({ id: "feedback" })])], "", null, { [navKey("feedback", "feedback")]: { count: 2 } });
		expect(badgeText(one!.badge)).toBe("2");
		expect(badgeText({ count: 0, note: "healthy" })).toBe("healthy");
		expect(badgeText(undefined)).toBeUndefined();
	});

	test("a row that asks for a badge gets its mod's count from the sidebar's counts", () => {
		const mods = [mod("studio", [row({ id: "studio", badge: { kind: "showcase", where: "Status.state:new" } })]), mod("plain", [row({ id: "plain" })]), mod("quiet", [row({ id: "quiet", badge: { kind: "x" } })])];
		const counts: Record<string, number> = { studio: 3, plain: 5, quiet: 0 };
		const badges = countBadges(mods, (app) => counts[app] ?? 0);
		expect(badges).toEqual({ [navKey("studio", "studio")]: { count: 3 } });
		const rows = navRows(mods, "", null, badges);
		expect(rows.map((r) => badgeText(r.badge))).toEqual(["3", undefined, undefined]);
	});
});

describe("placeRows", () => {
	const rows = navRows([mod("plan", [row({ id: "plan", where: "more" })]), mod("running", [row({ id: "running", where: "top" })])], "", null);

	test("a row goes where the person put it, and remembers where its mod put it", () => {
		const placed = placeRows(rows, { "plan/plan": "top", "running/running": "more" });
		expect(placed.map((one) => [one.key, one.where, one.defaultWhere])).toEqual([
			["plan/plan", "top", "more"],
			["running/running", "more", "top"],
		]);
	});

	test("a row the person did not move, or a key of a mod that is gone, changes nothing", () => {
		expect(placeRows(rows, { "gone/row": "top" })).toEqual(rows);
		expect(placeRows(rows, undefined)).toEqual(rows);
	});

	test("moving a row back where its mod put it forgets the choice", () => {
		const [plan] = rows;
		const moved = withPlacement({}, plan!, "top");
		expect(moved).toEqual({ "plan/plan": "top" });
		expect(withPlacement(moved, plan!, "more")).toEqual({});
	});
});

describe("modulesUsed", () => {
	test("a row with a hover names its view by the registry's key", () => {
		const [one] = navRows([mod("tickets", [row({ id: "board", hover: "views/hover.json", badge: { query: { kind: "project" }, tone: "warn" } })])], "/w", null);
		expect(one!.hover).toBe("tickets/hover");
		expect(viewKey("m", "views/deep/card.yaml")).toBe("m/deep/card");
		const [plain] = navRows([mod("m", [row({ id: "x" })])], "/w", null);
		expect(plain!.hover).toBeUndefined();
	});

	test("the modules a mod's views draw", () => {
		const views = [{ id: "v", view: { body: [{ type: "module", src: "yard:studio" }] } }];
		expect(modulesUsed({ views } as unknown as ActiveMod)).toEqual(["yard:studio"]);
	});
});
