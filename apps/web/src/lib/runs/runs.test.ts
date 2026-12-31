// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Run, RunKpis, TestBaselineView } from "@yard/shared/contract";
import type { RunsApi, TestsApi } from "./runs-api.ts";
import { RunsOverview } from "./runs.svelte.ts";
import { baselineSummary, tabOf, testCounts, TestsState } from "./tests.svelte.ts";

const NOW = new Date("2026-12-30T12:00:00Z");
const run = (id: string, over: Partial<Run> = {}): Run =>
	({ id, number: 1, kind: "agent", status: "succeeded", title: id, projectId: "p1", startedAt: "2026-12-30T10:00:00Z", queuedAt: null, durationMs: 1000, diagnosis: null, ...over }) as Run;
const totals = { total: 0, succeeded: 0, failed: 0, successRate: null, medianDurationMs: null, costCents: 0 };
const kpis = (total: number): RunKpis => ({ since: "", until: "", current: { ...totals, total }, previous: { ...totals, total: 1 }, series: [{ day: "2026-12-30", runs: total, failed: 1 }] });

function fakeRuns(runs: Run[]) {
	const calls: { kpis: unknown[]; saved: unknown[] } = { kpis: [], saved: [] };
	const http: RunsApi = {
		runs: async () => ({ runs, nextBefore: null }),
		kpis: async (_org, q) => {
			calls.kpis.push(q);
			return kpis(q.kind === "deploy" ? 3 : 5);
		},
		machines: async () => [],
		views: async () => [],
		saveView: async (_org, body) => {
			calls.saved.push(body);
			return { id: "v1", ...body } as never;
		},
		pins: async () => [
			{ id: "b", orgId: "o", projectId: null, entityKey: "doc:b", position: 2, createdAt: "" },
			{ id: "a", orgId: "o", projectId: null, entityKey: "doc:a", position: 1, createdAt: "" },
		],
		exportUrl: (org, q) => `/x/${org}?${new URLSearchParams(q as Record<string, string>)}`,
	};
	return { http, calls };
}

describe("RunsOverview", () => {
	test("reads the runs, the four KPI queries and the pins in order", async () => {
		const { http, calls } = fakeRuns([run("a"), run("b", { kind: "test" })]);
		const o = new RunsOverview(http, () => ({ org: "o", project: "p1", days: 7, kinds: [] }), () => NOW);
		await o.load();
		expect(o.runs.length).toBe(2);
		expect(calls.kpis.map((q) => (q as { kind?: string }).kind ?? "all")).toEqual(["all", "agent", "deploy", "test"]);
		expect((calls.kpis[0] as { project: string }).project).toBe("p1");
		expect(o.kpis.tiles[0]!.value).toBe("3");
		expect(o.kpis.days[0]).toMatchObject({ label: "Today, so far", succeeded: 4, failed: 1 });
		expect(o.pins.map((p) => p.id)).toEqual(["a", "b"]);
	});

	test("a tile filters the recent runs to its kind, a second click clears it; a day narrows them too", async () => {
		const { http } = fakeRuns([run("a"), run("b", { kind: "test" }), run("c", { startedAt: "2026-12-29T10:00:00Z" })]);
		const o = new RunsOverview(http, () => ({ org: "o", project: null, days: 30, kinds: [] }), () => NOW);
		await o.load();
		o.pickTile("tests");
		expect(o.recent.map((r) => r.id)).toEqual(["b"]);
		o.pickTile("tests");
		expect(o.recent.length).toBe(3);
		o.pickDay("2026-12-29");
		expect(o.recent.map((r) => r.id)).toEqual(["c"]);
	});

	test("diagnosed failures show until dismissed", async () => {
		const { http } = fakeRuns([run("a", { status: "failed", diagnosis: { cause: "offline", text: "gpu-box is offline", fixes: [] } })]);
		const o = new RunsOverview(http, () => ({ org: "o", project: null, days: 30, kinds: [] }), () => NOW);
		await o.load();
		expect(o.alerts.map((r) => r.id)).toEqual(["a"]);
		o.dismiss("a");
		expect(o.alerts).toEqual([]);
	});

	test("saving keeps the range and kinds; the sidebar pin is a pinned view", async () => {
		const { http, calls } = fakeRuns([]);
		const o = new RunsOverview(http, () => ({ org: "o", project: null, days: 7, kinds: ["agent"] }), () => NOW);
		await o.save("Agent week", true);
		expect(calls.saved[0]).toMatchObject({ app: "runs", layout: "dashboard", pinnedToSidebar: true, starred: false, query: { q: "range:7d kind:agent" } });
		expect(o.exportUrl()).toContain("kind=agent");
	});

	test("Runs on reads the runs there; a status narrows the recent runs; View all shows past twelve; admins read minutes and loads", async () => {
		const queries: unknown[] = [];
		const many = Array.from({ length: 15 }, (_, i) => run(`r${i}`, { status: i < 2 ? "running" : i < 5 ? "failed" : "succeeded" }));
		const { http, calls } = fakeRuns(many);
		const machine = { id: "m1", name: "gpu-box", kind: "box", online: true } as never;
		const o = new RunsOverview(
			{
				...http,
				runs: async (org, q) => (queries.push(q), http.runs(org, q)),
				machines: async () => [machine],
				load: async () => ({ cpu: 64, mem: 71 }),
				minutes: async () => ({ period: "2026-12", minutes: 212, boxMinutes: 0, included: 600 }),
			},
			() => ({ org: "o", project: null, days: 30, kinds: [], where: "m1", status: "failed", admin: true }),
			() => NOW,
		);
		await o.load();
		await Promise.resolve();
		expect(queries[0]).toMatchObject({ machine: "m1" });
		expect((calls.kpis[0] as { machine?: string }).machine).toBe("m1");
		expect(o.recent.map((r) => r.id)).toEqual(["r2", "r3", "r4"]);
		expect(o.running).toBe(2);
		expect(o.minutes?.included).toBe(600);
		expect(o.loads.get("m1")).toEqual({ cpu: 64, mem: 71 });
		expect(o.exportUrl()).toContain("machine=m1");
		const all = new RunsOverview(http, () => ({ org: "o", project: null, days: 30, kinds: [] }), () => NOW);
		await all.load();
		expect([all.recent.length, all.more, all.minutes]).toEqual([12, true, null]);
		all.toggleExpanded();
		expect(all.recent.length).toBe(15);
	});
});

describe("TestsState", () => {
	const view = (over: Partial<TestBaselineView> = {}): TestBaselineView => ({ baseline: null, configured: true, progress: [], ...over });

	test("reads test runs and each repository's config and baseline per project", async () => {
		const asked: unknown[] = [];
		const http: TestsApi = {
			runs: async (_org, q) => {
				asked.push(q);
				return { runs: [run("t", { kind: "test", status: "failed" })], nextBefore: null };
			},
			repos: async (ws) => (ws === "p1" ? [{ repo: { id: "r1", fullName: "acme/web" } } as never] : []),
			config: async () => null,
			baseline: async () => view({ configured: false }),
			retake: async () => view({ baseline: { status: "running" } as never }),
		};
		const s = new TestsState(http, () => ({ org: "o", projects: [{ id: "p1", key: "SHED", name: "Shed" }], days: 30 }), () => NOW);
		await s.load();
		expect(asked[0]).toMatchObject({ kind: "test", project: "p1" });
		expect(s.failing).toBe(1);
		expect(s.repos.map((r) => [r.project.key, r.repo.fullName, r.config])).toEqual([["SHED", "acme/web", null]]);
		await s.retake(s.repos[0]!);
		expect(baselineSummary(s.repos[0]!.baseline).label).toBe("Running");
	});

	test("baseline summaries, counts and tabs", () => {
		expect(baselineSummary(null).label).toBe("Not read");
		expect(baselineSummary(view({ configured: false })).label).toBe("No test config");
		expect(baselineSummary(view()).label).toBe("No baseline");
		const b = { status: "ready", stale: false, branch: "main", failures: [{ kind: "test", file: "a", name: "b" }] } as never;
		expect(baselineSummary(view({ baseline: b }))).toEqual({ label: "1 failing on main", tone: "warn" });
		expect(testCounts({ testsPassed: 41, testsFailed: 2 })).toBe("41 passed · 2 failed");
		expect(testCounts({ testsPassed: null, testsFailed: null })).toBe("No results");
		expect(tabOf("configs")).toBe("configs");
		expect(tabOf("x")).toBe("runs");
	});
});
