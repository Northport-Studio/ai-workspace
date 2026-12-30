// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ADMIN_SECTIONS, adminHref, adminPaletteRows, adminSection } from "./sections.ts";
import { auditActors, auditArea, auditAreas, bucketShare, bucketStatus, counts, emailKinds, feedbackHandled, filterAudit, filterBuckets, filterEmails, filterFeedback, filterRunners, filterSettings, filterUsers, listOrgs, runnerStatus, showingText, userStatus, type RunnerRowLike } from "./tables.ts";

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

describe("storage", () => {
	const bucket = (name: string, isDefault: boolean, acceptsNew: boolean, workspaces: number | null) => ({ name, bucket: `yard-${name.toLowerCase()}`, provider: "r2", isDefault, acceptsNew, workspaces });
	const buckets = [bucket("EU", true, true, 6), bucket("US", false, true, 2), bucket("Old", false, false, 0)];
	test("status: default, takes new, closed", () => expect(buckets.map(bucketStatus)).toEqual(["default", "open", "closed"]));
	test("status chip and search over name, bucket and provider", () => {
		expect(filterBuckets(buckets, { query: "", status: "closed" }).map((b) => b.name)).toEqual(["Old"]);
		expect(filterBuckets(buckets, { query: "yard-us", status: "all" }).map((b) => b.name)).toEqual(["US"]);
		expect(filterBuckets(buckets, { query: "R2", status: "open" }).map((b) => b.name)).toEqual(["US"]);
	});
	test("share of the placed workspaces", () => {
		expect(bucketShare(buckets[0]!, buckets)).toBe(0.75);
		expect(bucketShare(buckets[2]!, buckets)).toBe(0);
		expect(bucketShare(bucket("X", false, true, null), [bucket("X", false, true, null)])).toBe(0);
	});
});

describe("email", () => {
	const email = (to: string, kind: string, status: "sent" | "failed" | "logged", error: string | null = null) => ({ to, kind, subject: `${kind} for ${to}`, status, error });
	const emails = [email("ada@northport.dev", "signup", "sent"), email("sam@kelp.io", "invite", "failed", "550 mailbox full"), email("ada@northport.dev", "invite", "logged")];
	test("kinds A to Z, once each", () => expect(emailKinds(emails)).toEqual(["invite", "signup"]));
	test("status, kind and search together", () => {
		expect(filterEmails(emails, { query: "", status: "failed", kind: "" }).map((e) => e.to)).toEqual(["sam@kelp.io"]);
		expect(filterEmails(emails, { query: "ada", status: "all", kind: "invite" }).map((e) => e.status)).toEqual(["logged"]);
		expect(filterEmails(emails, { query: "mailbox", status: "all", kind: "" })).toHaveLength(1);
		expect(filterEmails(emails, { query: "", status: "all", kind: "" })).toHaveLength(3);
	});
});

describe("audit", () => {
	const ev = (action: string, actor: { id: string; name: string } | null, targetId: string | null = null, ip: string | null = null) => ({ action, actor, targetKind: targetId ? "runner" : null, targetId, ip });
	const ada = { id: "u1", name: "Ada" };
	const sam = { id: "u2", name: "Sam" };
	const events = [ev("runner.update", ada, "run_1", "10.0.0.1"), ev("user.disable", sam), ev("signup.requires_approval", null), ev("runner.delete", sam, "run_2")];
	test("area is the part before the first dot", () => {
		expect(auditArea("runner.update")).toBe("runner");
		expect(auditArea("claim")).toBe("claim");
		expect(auditAreas(events)).toEqual(["runner", "signup", "user"]);
	});
	test("actors by name, with someone who left", () => expect(auditActors(events)).toEqual([{ id: "u1", name: "Ada" }, { id: "u2", name: "Sam" }, { id: "", name: "Someone who left" }]));
	test("area, actor and search", () => {
		expect(filterAudit(events, { query: "", area: "runner", actor: "" }).map((e) => e.targetId)).toEqual(["run_1", "run_2"]);
		expect(filterAudit(events, { query: "", area: "runner", actor: "u2" }).map((e) => e.targetId)).toEqual(["run_2"]);
		expect(filterAudit(events, { query: "", area: "", actor: null }).map((e) => e.action)).toEqual(["signup.requires_approval"]);
		expect(filterAudit(events, { query: "10.0.0", area: "", actor: "" }).map((e) => e.action)).toEqual(["runner.update"]);
		expect(filterAudit(events, { query: "sam", area: "", actor: "" })).toHaveLength(2);
	});
});

describe("feedback", () => {
	const fb = (kind: string, status: "new" | "seen" | "in_progress" | "done", body: string, author: { name: string; email: string } | null = null) => ({ kind, status, body, author });
	const items = [fb("bug", "new", "Crops lose focus"), fb("feature", "done", "Dark mode", { name: "Ada", email: "ada@northport.dev" }), fb("bug", "in_progress", "Slow sync")];
	test("done is handled, everything else is open", () => expect(items.map(feedbackHandled)).toEqual([false, true, false]));
	test("open or handled, kind and search", () => {
		expect(filterFeedback(items, { query: "", status: "open", kind: "" }).map((f) => f.body)).toEqual(["Crops lose focus", "Slow sync"]);
		expect(filterFeedback(items, { query: "", status: "handled", kind: "" }).map((f) => f.body)).toEqual(["Dark mode"]);
		expect(filterFeedback(items, { query: "sync", status: "all", kind: "bug" })).toHaveLength(1);
		expect(filterFeedback(items, { query: "northport", status: "all", kind: "" }).map((f) => f.body)).toEqual(["Dark mode"]);
	});
});

describe("system settings", () => {
	const settings = [{ key: "signup.requiresApproval", value: "true" }, { key: "hosting.edgeLimits", value: '{"rps":20}' }];
	test("search by key or value", () => {
		expect(filterSettings(settings, "SIGNUP").map((s) => s.key)).toEqual(["signup.requiresApproval"]);
		expect(filterSettings(settings, "rps").map((s) => s.key)).toEqual(["hosting.edgeLimits"]);
		expect(filterSettings(settings, " ")).toHaveLength(2);
	});
});
