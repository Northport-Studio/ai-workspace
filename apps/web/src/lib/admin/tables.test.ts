// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ADMIN_SECTIONS, adminHref, adminPaletteRows, adminSection } from "./sections.ts";
import { counts, filterRunners, filterUsers, listOrgs, runnerStatus, showingText, userStatus, type RunnerRowLike } from "./tables.ts";

const org = (name: string, turns: number, previousTurns: number, createdAt = "2026-01-01") => ({ name, slug: name.toLowerCase(), turns, previousTurns, costUsd: 0, createdAt });

describe("listOrgs", () => {
	const orgs = [org("Acme", 10, 2), org("Bolt", 30, 40, "2026-06-01"), org("Crow", 10, 10)];
	test("most active first, ties by name", () => expect(listOrgs(orgs, "", "active").map((o) => o.name)).toEqual(["Bolt", "Acme", "Crow"]));
	test("growing and dropping by the change", () => {
		expect(listOrgs(orgs, "", "growing")[0]?.name).toBe("Acme");
		expect(listOrgs(orgs, "", "dropping")[0]?.name).toBe("Bolt");
	});
	test("search by name or slug", () => expect(listOrgs(orgs, " CRO ", "newest").map((o) => o.name)).toEqual(["Crow"]));
	test("does not reorder the input", () => {
		listOrgs(orgs, "", "growing");
		expect(orgs[0]?.name).toBe("Acme");
	});
});

describe("users", () => {
	const base = { isAdmin: false, isOwner: false, disabled: false, approved: true };
	const users = [base, { ...base, isOwner: true }, { ...base, approved: false }, { ...base, approved: false, disabled: true }];
	test("status: disabled over waiting over admin", () => expect(users.map(userStatus)).toEqual(["active", "admin", "waiting", "disabled"]));
	test("filter and counts", () => {
		expect(filterUsers(users, "waiting")).toHaveLength(1);
		expect(filterUsers(users, "all")).toHaveLength(4);
		expect(counts(users, ["all", "active", "admin", "waiting", "disabled"] as const, userStatus)).toEqual({ all: 4, active: 1, admin: 1, waiting: 1, disabled: 1 });
	});
});

describe("runners", () => {
	const r = (over: Partial<RunnerRowLike>): RunnerRowLike => ({ name: "box", kind: "org", online: true, ...over });
	const runners = [r({ name: "yard-01", kind: "official" }), r({ name: "mac", kind: "personal", online: false }), r({ name: "ci", org: { name: "Acme" }, device: { change: {} } })];
	test("status", () => expect(runners.map(runnerStatus)).toEqual(["online", "offline", "attention"]));
	test("filters by status, kind and search", () => {
		expect(filterRunners(runners, { query: "", status: "all", kind: "official" }).map((x) => x.name)).toEqual(["yard-01"]);
		expect(filterRunners(runners, { query: "acme", status: "all", kind: "any" }).map((x) => x.name)).toEqual(["ci"]);
		expect(filterRunners(runners, { query: "", status: "offline", kind: "any" }).map((x) => x.name)).toEqual(["mac"]);
	});
});

test("showingText", () => {
	expect(showingText(3, 3, ["person", "people"])).toBe("3 people");
	expect(showingText(25, 40, ["person", "people"])).toBe("Showing 1–25 of 40");
});

describe("sections", () => {
	test("eleven sections with icons", () => {
		expect(ADMIN_SECTIONS).toHaveLength(11);
		expect(ADMIN_SECTIONS.every((s) => s.icon)).toBe(true);
	});
	test("hrefs and the section of a path", () => {
		expect(adminHref("")).toBe("/admin");
		expect(adminSection("/admin/users/").label).toBe("People");
		expect(adminSection("/admin").label).toBe("Overview");
		expect(adminSection("/admin/nope").label).toBe("Overview");
	});
	test("palette rows filter by what is typed", () => {
		expect(adminPaletteRows("")).toHaveLength(11);
		expect(adminPaletteRows("comp").map((r) => r.href)).toEqual(["/admin/runners"]);
		expect(adminPaletteRows("overview")[0]).toMatchObject({ id: "admin:overview", group: "Admin", href: "/admin" });
	});
});

describe("stat", () => {
	test("delta tones by which way is good", async () => {
		const { statDelta } = await import("./stat.ts");
		expect(statDelta(120, 100)).toMatchObject({ text: "20%", dir: "up", tone: "good" });
		expect(statDelta(120, 100, { good: "down" }).tone).toBe("bad");
		expect(statDelta(5, 0).dir).toBe("new");
		expect(statDelta(0.12, 0.1, { kind: "points" }).text).toBe("2.0 pts");
		expect(statDelta(3, 3).dir).toBe("flat");
	});
	test("spark path", async () => {
		const { sparkPath } = await import("./stat.ts");
		expect(sparkPath([1])).toBeNull();
		expect(sparkPath([0, 10])?.last).toEqual({ x: 96, y: 2 });
	});
});
