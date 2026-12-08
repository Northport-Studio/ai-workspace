/**
 * Test runs as runners report them (`TestRuns`): a runner speaks only for its own workspaces, a run still going is on
 * its project, one that ended is kept, and a total the tool did not announce is estimated from the last run of the
 * same command in the same repository that ran to its end.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TestRun } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { chat, chatMessage, container, org, runner, testRunResult, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

let t: TestApp;
let wsId = "";
let ctrId = "";
let ours = "";
let other = "";
const published: { name: string; payload: { containerId?: string; testRuns?: TestRun[] } }[] = [];

const run = (over: Partial<TestRun> = {}): TestRun => ({
	id: "ctr-1:run-a",
	command: "bun run e2e",
	label: "e2e",
	repo: "atlas",
	origin: "agent",
	processId: null,
	source: "output",
	tool: "bun-test",
	unit: "tests",
	passed: 3,
	failed: 0,
	skipped: 0,
	total: null,
	totalKind: null,
	current: "cart.test.ts",
	failures: [],
	lastLine: "(pass) cart > adds",
	startedAt: new Date(Date.now() - 60_000).toISOString(),
	lastReportAt: new Date().toISOString(),
	state: "running",
	endedAt: null,
	exitCode: null,
	...over,
});
const report = (runnerId: string, r: TestRun, slug: string | null = "slow-suite") => t.deps.testRuns.onProgress(runnerId, { workspaceId: wsId, container: slug, run: r });
const listed = () => t.deps.testRuns.forContainer(wsId, ctrId);

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	const [o] = await db.insert(org).values({ slug: "northport", name: "Northport" }).returning();
	const mk = async (name: string) => (await db.insert(runner).values({ scope: "org", orgId: o!.id, name, tokenHash: `h-${name}`, version: "0.66.0", capabilities: {} as RunnerCapabilities }).returning())[0]!.id;
	ours = await mk("box-01");
	other = await mk("box-02");
	const [w] = await db.insert(workspace).values({ orgId: o!.id, slug: "assets", name: "Assets", runnerId: ours }).returning();
	wsId = w!.id;
	const [c] = await db.insert(container).values({ workspaceId: wsId, slug: "slow-suite", title: "Slow suite", instructions: "", status: "ready" }).returning();
	ctrId = c!.id;
	t.deps.broker.subscribe(`ws:${wsId}`, { send: (text: string) => published.push(JSON.parse(text)) } as never);
});
afterAll(() => t?.close());

describe("test runs", () => {
	test("a runner that does not hold the workspace is not listened to, nor is a project it makes up", async () => {
		await report(other, run());
		await report(ours, run(), "no-such-project");
		expect(await listed()).toEqual([]);
		expect(published.filter((p) => p.name === "container.tests")).toEqual([]);
	});

	test("a run still going is on its project, with no total and nothing estimated the first time", async () => {
		await report(ours, run());
		const [first] = await listed();
		expect(first).toMatchObject({ state: "running", passed: 3, total: null, totalKind: null });
		const event = published.findLast((p) => p.name === "container.tests");
		expect(event?.payload).toMatchObject({ containerId: ctrId, testRuns: [{ id: "ctr-1:run-a", passed: 3 }] });
	});

	test("its result is kept when it ends, and a late report of it changes nothing", async () => {
		await report(ours, run({ state: "failed", passed: 116, failed: 2, total: 118, totalKind: "exact", endedAt: new Date().toISOString(), exitCode: 1, failures: [{ file: "cart.test.ts", name: "cart > empties" }] }));
		await report(ours, run({ passed: 4 }));
		expect(await listed()).toMatchObject([{ state: "failed", passed: 116, failed: 2 }]);
		const stored = await t.deps.db.select().from(testRunResult).where(eq(testRunResult.containerId, ctrId));
		expect(stored).toMatchObject([{ repo: "atlas", command: "bun run e2e", finished: 118 }]);
	});

	test("the next run of the same command in the same repository reads 'about' that total; another command has none", async () => {
		await report(ours, run({ id: "ctr-1:run-b", passed: 10 }));
		await report(ours, run({ id: "ctr-1:run-c", command: "bun run unit", label: "unit", passed: 10, startedAt: new Date().toISOString() }));
		await report(ours, run({ id: "ctr-1:run-d", repo: "other-repo", passed: 10, startedAt: new Date().toISOString() }));
		const runs = await listed();
		expect(runs.map((r) => [r.id, r.state, r.total, r.totalKind])).toEqual([
			["ctr-1:run-b", "running", 118, "estimate"],
			["ctr-1:run-c", "running", null, null],
			["ctr-1:run-d", "running", null, null],
			["ctr-1:run-a", "failed", 118, "exact"],
		]);
	});

	test("a run that was stopped is kept but is nobody's estimate; an announced total is never replaced", async () => {
		await report(ours, run({ id: "ctr-1:run-c", command: "bun run unit", label: "unit", state: "stopped", passed: 10, endedAt: new Date().toISOString() }));
		await report(ours, run({ id: "ctr-1:run-e", command: "bun run unit", label: "unit", passed: 2 }));
		await report(ours, run({ id: "ctr-1:run-b", passed: 20, total: 40, totalKind: "exact" }));
		const byId = Object.fromEntries((await listed()).map((r) => [r.id, r]));
		expect(byId["ctr-1:run-e"]).toMatchObject({ total: null, totalKind: null });
		expect(byId["ctr-1:run-b"]).toMatchObject({ total: 40, totalKind: "exact" });
		expect(byId["ctr-1:run-c"]).toMatchObject({ state: "stopped" });
	});

	test("a run started in a turn belongs to that turn's chat; another chat of the project does not get it", async () => {
		const { db } = t.deps;
		const [mine] = await db.insert(chat).values({ workspaceId: wsId, containerId: ctrId }).returning();
		await db.insert(chat).values({ workspaceId: wsId, containerId: ctrId });
		await db.insert(chatMessage).values({ chatId: mine!.id, seq: 1, role: "agent", text: "Ran the suite.", meta: { turnId: "evc_turn1" } });
		await report(ours, run({ id: "ctr-1:run-f", command: "bun run lint", label: "lint", processId: "evc_turn1:4242" }));
		await report(ours, run({ id: "ctr-1:run-g", command: "bun run lint", label: "lint", processId: null }));
		const byId = Object.fromEntries((await listed()).map((r) => [r.id, r]));
		expect(byId["ctr-1:run-f"]).toMatchObject({ turnId: "evc_turn1", chatId: mine!.id });
		expect(byId["ctr-1:run-g"]?.chatId).toBeUndefined();
	});

	test("a pull request lists each command's latest failed run with its base result; a later pass of the command takes it out", async () => {
		const later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
		const failure = { file: "nav.test.ts", name: "nav > opens" };
		await report(ours, run({ id: "ctr-1:run-h", dir: "apps/web", state: "failed", failed: 1, endedAt: later(1), exitCode: 1, failures: [failure] }));
		await report(ours, run({ id: "ctr-1:run-i", origin: "compare", state: "failed", failed: 1, endedAt: later(2), exitCode: 1, failures: [failure] }));
		await t.deps.testRuns.setBase(wsId, ctrId, "ctr-1:run-a", { branch: "main", sha: "abc1234", state: "checked", new: [], alsoOnBase: [{ file: "cart.test.ts", name: "cart > empties" }], why: null, checkedAt: later(3) });
		const ids = async () => (await t.deps.testRuns.forPull(ctrId, "atlas")).map((r) => [r.id, r.base?.state ?? null]);
		expect(await ids()).toEqual([
			["ctr-1:run-h", null],
			["ctr-1:run-a", "checked"],
		]);
		await report(ours, run({ id: "ctr-1:run-j", state: "passed", passed: 118, total: 118, totalKind: "exact", endedAt: later(4), exitCode: 0 }));
		expect(await ids()).toEqual([["ctr-1:run-h", null]]);
		expect(await t.deps.testRuns.forPull(ctrId, "other-repo")).toEqual([]);
	});
});
