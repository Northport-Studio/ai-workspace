/**
 * Admin insights read each number for a period next to the period before.
 * Seeded turns sit on either side of the boundary, so a number that lands in
 * the wrong period, bucket or group shows.
 */
import { afterEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentUsage, runMinuteUsage, user, workspace } from "../db/schema/index.ts";
import { claimAdmin, createTestApp, type TestApp } from "../testing/harness.ts";
import { insightWindow } from "./admin-insights.ts";

let t: TestApp;
afterEach(() => t?.close());

const DAY = 86_400_000;

async function adminApp() {
	t = await createTestApp();
	const alex = await t.signUp("alex@northport.dev");
	await claimAdmin(alex);
	return alex;
}

test("the window covers whole UTC days with today, and the comparison is as long as the period so far", () => {
	const now = new Date("2026-10-22T15:30:00Z");
	const w = insightWindow(7, "previous", now);
	expect(w.from.toISOString()).toBe("2026-10-16T00:00:00.000Z");
	expect(w.previousFrom.toISOString()).toBe("2026-10-09T00:00:00.000Z");
	expect(w.previousTo.toISOString()).toBe("2026-10-15T15:30:00.000Z");
	expect(w.buckets).toHaveLength(7);
	const year = insightWindow(30, "year", now);
	expect(year.from.getTime() - year.previousFrom.getTime()).toBe(365 * DAY);
	const hours = insightWindow(1, "previous", now);
	expect(hours.buckets).toHaveLength(24);
	expect(hours.from.toISOString()).toBe("2026-10-21T16:00:00.000Z");
});

test("overview, usage, compare, organizations and people count this period against the one before", async () => {
	const alex = await adminApp();
	const sam = await t.signUp("sam@northport.dev");
	const north = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const kelp = ((await (await sam.post("/v1/orgs", { name: "Kelp" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId: north, slug: "w", name: "W", status: "ready", createdBy: alex.id }).returning();
	const now = Date.now();
	const turn = (orgId: string, userId: string, daysAgo: number, extra: Partial<typeof agentUsage.$inferInsert> = {}) => ({
		orgId,
		workspaceId: ws!.id,
		userId,
		provider: "claude",
		model: "opus",
		accountKind: "signin" as const,
		durationMs: 1000,
		inputTokens: 100,
		outputTokens: 10,
		cacheReadTokens: 300,
		costUsd: 1,
		ok: "ok" as const,
		at: new Date(now - daysAgo * DAY),
		...extra,
	});
	// Today's turn, inside today's bucket even in the first minutes after UTC midnight.
	const today = (orgId: string, userId: string) => ({
		...turn(orgId, userId, 0),
		at: new Date(Math.max(now - 60_000, new Date(now).setUTCHours(0, 0, 0, 0))),
	});
	await t.deps.db.insert(agentUsage).values([
		// This week: Northport three turns (one failed, one on sonnet), Kelp one on codex without a cost.
		today(north, alex.id),
		turn(north, alex.id, 1, { ok: "error" }),
		turn(north, sam.id, 2, { model: "sonnet", costUsd: 0.5 }),
		turn(kelp, sam.id, 3, { provider: "codex", model: "gpt-6", costUsd: null }),
		// The week before: Kelp four turns, Northport one.
		...[8, 9, 10, 11].map((d) => turn(kelp, sam.id, d)),
		turn(north, alex.id, 12),
	]);

	const o = (await (await alex.get("/v1/admin/insights/overview?days=7")).json()) as any;
	expect(o.range.buckets).toHaveLength(7);
	expect(o.turns).toEqual({ current: 4, previous: 5 });
	expect(o.costUsd).toEqual({ current: 2.5, previous: 5 });
	expect(o.failedTurns).toEqual({ current: 1, previous: 0 });
	expect(o.activePeople).toEqual({ current: 2, previous: 2 });
	expect(o.newOrgs.current).toBe(2);
	expect(o.series.turns.current.reduce((a: number, b: number) => a + b, 0)).toBe(4);
	expect(o.series.turns.current.at(-1)).toBe(1);
	expect(o.changes.map((c: any) => [c.name, c.turns, c.previousTurns])).toEqual([
		["Northport", 3, 1],
		["Kelp", 1, 4],
	]);
	expect(o.needs.waiting.count).toBe(0);

	const u = (await (await alex.get("/v1/admin/insights/usage?days=7&groupBy=model")).json()) as any;
	expect(u.rows.map((r: any) => [r.label, r.detail, r.current.turns, r.previous.turns])).toEqual([
		["opus", "Claude Code", 2, 5],
		["sonnet", "Claude Code", 1, 0],
		["gpt-6", "Codex", 1, 0],
	]);
	expect(u.total.current).toMatchObject({ turns: 4, costUsd: 2.5, errors: 1, cacheReadTokens: 1200 });
	expect(u.uncosted).toEqual([{ provider: "codex", label: "Codex", turns: 1 }]);
	expect(u.series.keys.map((k: any) => k.key)).toEqual(["opus", "sonnet", "gpt-6"]);
	expect(u.series.all.cacheHitRate.current.filter((v: number) => v > 0).every((v: number) => Math.abs(v - 0.75) < 1e-9)).toBe(true);

	const byDay = (await (await alex.get("/v1/admin/insights/usage?days=7&groupBy=day")).json()) as any;
	expect(byDay.rows.reduce((s: number, r: any) => s + r.current.turns, 0)).toBe(4);
	expect(byDay.rows.reduce((s: number, r: any) => s + r.previous.turns, 0)).toBeGreaterThan(0);

	const cmp = (await (await alex.get("/v1/admin/insights/usage/compare?days=7&groupBy=org&a=" + north + "&b=" + kelp)).json()) as any;
	expect(cmp.a).toMatchObject({ label: "Northport", reach: 2, topShare: 1 });
	expect(cmp.a.current.turns).toBe(3);
	expect(cmp.b.previous.turns).toBe(4);
	expect(cmp.b.turns.previous.reduce((a: number, b: number) => a + b, 0)).toBe(4);
	expect((await alex.get(`/v1/admin/insights/usage/compare?a=${north}&b=${north}&groupBy=org`)).status).toBe(400);

	const orgs = (await (await alex.get("/v1/admin/insights/orgs?days=7")).json()) as any;
	const n = orgs.orgs.find((x: any) => x.id === north);
	expect(n).toMatchObject({ turns: 3, previousTurns: 1, costUsd: 2.5, activePeople: 2, workspaces: 1 });
	expect(n.daily).toHaveLength(14);
	expect(n.daily.reduce((a: number, b: number) => a + b, 0)).toBe(4);
	expect(orgs.activeOrgs).toEqual({ current: 2, previous: 2 });

	// Sam joined 20 days ago and ran agents in the first week and the second.
	await t.deps.db.update(user).set({ createdAt: new Date(now - 20 * DAY) }).where(eq(user.id, sam.id));
	const p = (await (await alex.get("/v1/admin/insights/people?days=30")).json()) as any;
	expect(p.people).toBe(2);
	expect(p.newAccounts.current).toBe(2);
	expect(p.funnel.current).toEqual({ signedUp: 2, inWorkspace: 1, ranAgent: 1, cameBack: 1 });
	expect(p.signupsPerWeek.current.reduce((a: number, b: number) => a + b, 0)).toBe(2);
	expect(p.cohorts).toHaveLength(7);
	expect(p.cohorts.at(-1).active).toHaveLength(1);
	expect(p.weeklyActive.current).toBe(2);
});

test("usage carries remote-run minutes for this month and the one before, by organization", async () => {
	const alex = await adminApp();
	const north = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const kelp = ((await (await alex.post("/v1/orgs", { name: "Kelp" })).json()) as { id: string }).id;
	const month = new Date().toISOString().slice(0, 7);
	const [y, m] = month.split("-").map(Number) as [number, number];
	const last = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
	await t.deps.db.insert(runMinuteUsage).values([
		{ orgId: north, period: month, minutes: 40, boxMinutes: 10 },
		{ orgId: north, period: last, minutes: 25, boxMinutes: 0 },
		{ orgId: kelp, period: month, minutes: 5, boxMinutes: 5 },
		{ orgId: kelp, period: "2001-01", minutes: 999, boxMinutes: 0 },
	]);
	const u = (await (await alex.get("/v1/admin/insights/usage?days=7")).json()) as any;
	expect(u.runMinutes).toMatchObject({ period: month, minutes: 45, boxMinutes: 15, previous: { period: last, minutes: 25, boxMinutes: 0 } });
	expect(u.runMinutes.orgs.map((o: any) => [o.name, o.minutes, o.boxMinutes, o.previousMinutes])).toEqual([
		["Northport", 40, 10, 25],
		["Kelp", 5, 5, 0],
	]);
});
