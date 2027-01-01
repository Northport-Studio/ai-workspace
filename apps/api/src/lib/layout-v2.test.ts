/** DM24: a project's move to layout v2, rehearsed, paused, moved, mirrored and announced; rolled back on failure. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SYNC_V2_PROTOCOL } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, item, project } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { LayoutMoves, layoutStatus, migrateProjectLayout, resumeInterruptedMoves } from "./layout-v2.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let runnerId: string;
let ws: string;
const calls: { method: string; params: Record<string, unknown> }[] = [];
const events: { state: string; step: string; error?: string | null }[] = [];
let answer: (method: string, params: Record<string, unknown>) => unknown;

const rehearsal = (ok = true) => ({ ok, entries: 10, moved: 3, incremental: false, missing: ok ? [] : ["fix-login/spec.md"] });
const moved = { migrated: true, resumed: false, moved: 3, version: 2, bundles: { "fix-login": "MOV-4.item" }, incremental: false, worktrees: { repaired: 1, failed: 0 } };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@layout.dev");
	orgId = await t.createOrg(owner, "Layout");
	runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, owner, { slug: "layout", name: "Layout", runnerId });
	await t.deps.db.update(project).set({ key: "MOV" }).where(eq(project.id, ws));
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: ws, slug: "fix-login", title: "Fix login", instructions: "Do it", status: "ready" }).returning();
	await t.deps.db.insert(item).values({ orgId, projectId: ws, number: 4, title: "Fix login", slug: "fix-login", containerId: ctr!.id });
	t.deps.links.isOnline = (() => true) as never;
	t.deps.links.protocol = (() => SYNC_V2_PROTOCOL) as never;
	t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		return answer(method, params);
	}) as never;
	t.deps.broker.tap((channel, name, payload) => {
		if (channel === `project:${ws}` && name === "project.migration") events.push(payload as never);
	});
});
afterAll(() => t.close());

beforeEach(async () => {
	calls.length = 0;
	events.length = 0;
	await t.deps.db.update(project).set({ layoutVersion: 1, migrationState: "live" }).where(eq(project.id, ws));
	await t.deps.db.update(item).set({ bundlePath: null }).where(eq(item.projectId, ws));
});

const row = async () => (await t.deps.db.select({ v: project.layoutVersion, s: project.migrationState }).from(project).where(eq(project.id, ws)))[0]!;

describe("layout v2 move (DM24)", () => {
	test("rehearses, pauses, moves, records the bundles, writes the mirrors and goes live on v2", async () => {
		answer = (method, params) => (method === "layout.migrate" ? (params.rehearse ? { migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal() } : moved) : { written: 1, skipped: 0 });
		let busy = 2;
		const chats = { busyIn: () => (busy > 0 ? busy-- : 0), drainWorkspace: async () => {} };
		const result = await migrateProjectLayout({ ...t.deps, chats }, ws, { drainMs: 5_000 });
		expect(result).toMatchObject({ outcome: "moved", moved: 3, layoutVersion: 2 });
		expect(calls.map((c) => [c.method, !!c.params.rehearse])).toEqual([
			["layout.migrate", true],
			["layout.migrate", false],
			["meta.write", false],
		]);
		expect(calls[0]!.params.items).toEqual([{ slug: "fix-login", key: "MOV", n: 4, title: "Fix login" }]);
		expect(events.map((e) => `${e.state}:${e.step}`)).toEqual(["pausing:pause", "paused:pause", "moving:move", "moving:meta", "live:done"]);
		expect(busy).toBe(0);
		expect(await row()).toEqual({ v: 2, s: "live" });
		const [it] = await t.deps.db.select({ b: item.bundlePath }).from(item).where(eq(item.projectId, ws));
		expect(it!.b).toBe(".yard/items/MOV-4.item");
		expect(await layoutStatus(t.deps, ws)).toEqual({ layoutVersion: 2, migrationState: "live", pendingItems: 0, blocker: null });
	});

	test("a failed rehearsal stops before anything pauses or moves", async () => {
		answer = () => ({ migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal(false) });
		const result = await migrateProjectLayout(t.deps, ws);
		expect(result.outcome).toBe("rehearsal_failed");
		expect(calls).toHaveLength(1);
		expect(events).toEqual([expect.objectContaining({ state: "live", step: "rehearse", error: expect.stringContaining("fix-login/spec.md") })]);
		expect(await row()).toEqual({ v: 1, s: "live" });
	});

	test("rehearse only: the folder is not moved", async () => {
		answer = () => ({ migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal() });
		expect((await migrateProjectLayout(t.deps, ws, { rehearseOnly: true })).outcome).toBe("rehearsed");
		expect(calls).toHaveLength(1);
		expect(await row()).toEqual({ v: 1, s: "live" });
	});

	test("a move that fails is rolled back, and the project is live on v1 again", async () => {
		answer = (method, params) => {
			if (method === "layout.migrate" && params.rehearse) return { migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal() };
			if (method === "layout.migrate") throw new Error("disk full");
			return { reversed: 3, restored: 0 };
		};
		const result = await migrateProjectLayout(t.deps, ws, { drainMs: 0 });
		expect(result).toMatchObject({ outcome: "rolled_back", layoutVersion: 1, error: "disk full" });
		expect(calls.map((c) => c.method)).toEqual(["layout.migrate", "layout.migrate", "layout.rollback"]);
		expect(events.at(-1)).toMatchObject({ state: "live", step: "rollback", error: "disk full" });
		expect(await row()).toEqual({ v: 1, s: "live" });
	});

	test("a project being moved is not moved twice", async () => {
		await t.deps.db.update(project).set({ migrationState: "moving" }).where(eq(project.id, ws));
		expect(migrateProjectLayout(t.deps, ws)).rejects.toThrow(/being moved/);
	});

	test("a move cut off by a restart is finished from the runner's journal, and the project is live on v2", async () => {
		// The API died while the runner was applying: the row says moving, the runner has a journal half done.
		await t.deps.db.update(project).set({ migrationState: "moving" }).where(eq(project.id, ws));
		answer = (method) => (method === "layout.status" ? { version: 1, state: "applying", moves: 2 } : method === "layout.migrate" ? { ...moved, resumed: true } : { written: 1, skipped: 0 });
		const [result] = await resumeInterruptedMoves(t.deps);
		expect(result).toMatchObject({ outcome: "moved", layoutVersion: 2 });
		// Never rehearsed or planned again: the runner finishes its saved plan.
		expect(calls.map((c) => [c.method, !!c.params.rehearse])).toEqual([
			["layout.status", false],
			["layout.migrate", false],
			["meta.write", false],
		]);
		expect(await row()).toEqual({ v: 2, s: "live" });
		const [it] = await t.deps.db.select({ b: item.bundlePath }).from(item).where(eq(item.projectId, ws));
		expect(it!.b).toBe(".yard/items/MOV-4.item");
		// Run again: nothing is left to resume.
		calls.length = 0;
		expect(await resumeInterruptedMoves(t.deps)).toEqual([]);
		expect(calls).toHaveLength(0);
	});

	test("a move cut off before the runner began leaves the project live on v1, for the next pass", async () => {
		await t.deps.db.update(project).set({ migrationState: "paused" }).where(eq(project.id, ws));
		answer = (method) => (method === "layout.status" ? { version: 1, state: null, moves: 0 } : { migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal() });
		const [result] = await resumeInterruptedMoves(t.deps);
		expect(result).toMatchObject({ outcome: "rolled_back", layoutVersion: 1 });
		expect(calls.map((c) => c.method)).toEqual(["layout.status"]);
		expect(await row()).toEqual({ v: 1, s: "live" });
		expect(await new LayoutMoves({ ...t.deps, env: { ...t.deps.env, LAYOUT_V2_MOVE: "on" } }).candidates()).toContain(ws);
	});

	test("an upgraded install moves by itself: the default is on", async () => {
		const { loadEnv } = await import("../env.ts");
		expect(loadEnv({ NODE_ENV: "test" }).LAYOUT_V2_MOVE).toBe("on");
	});

	test("the background pass does nothing when off, and only rehearses in rehearse mode", async () => {
		answer = () => ({ migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal: rehearsal() });
		expect(await new LayoutMoves({ ...t.deps, env: { ...t.deps.env, LAYOUT_V2_MOVE: "off" } }).pass()).toBe(0);
		expect(calls).toHaveLength(0);
		const moves = new LayoutMoves({ ...t.deps, env: { ...t.deps.env, LAYOUT_V2_MOVE: "rehearse" } });
		expect(await moves.candidates()).toContain(ws);
		await moves.pass();
		expect(calls.filter((c) => c.params.workspaceId === ws).map((c) => c.params.rehearse)).toEqual([true]);
		expect(await row()).toEqual({ v: 1, s: "live" });
		// Passed: not rehearsed again on the next pass.
		expect(await moves.candidates()).not.toContain(ws);
	});
});
