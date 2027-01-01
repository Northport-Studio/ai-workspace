/** DM44: the dry run, staged enablement per org, the org rollback, the soak record and the gated cleanup. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SYNC_V2_PROTOCOL } from "@yard/shared/protocol";
import { eq, inArray, sql } from "drizzle-orm";
import { dataMigration, item, migrationEvent, orgMigration, project, runner } from "../../db/schema/index.ts";
import { claimAdmin, createTestApp, json, okJson, type TestApp, type TestUser } from "../../testing/harness.ts";
import { LayoutMoves, migrateProjectLayout } from "../layout-v2.ts";
import { CLEANUP_STEPS, migrationSoak, runCleanupStep } from "./cleanup.ts";
import { dryRun, moveMode, rollbackOrg, setOrgFlag } from "./rollout.ts";
import { CLEANUP_MIN_CLI_VERSION, soakGate } from "./soak.ts";

let t: TestApp;
let admin: TestUser;
let orgId: string;
let runnerId: string;
let ws: string;
let online = true;
const calls: { method: string; params: Record<string, unknown> }[] = [];
let answer: (method: string, params: Record<string, unknown>) => unknown;

const rehearsal = { ok: true, entries: 10, moved: 3, incremental: false, missing: [] };
const moved = { migrated: true, resumed: false, moved: 3, version: 2, bundles: {}, incremental: false, worktrees: { repaired: 0, failed: 0 } };
const runnerAnswers = (method: string, params: Record<string, unknown>) => {
	if (method === "layout.migrate") return params.rehearse ? { migrated: false, resumed: false, moved: 0, version: 1, bundles: {}, rehearsal } : moved;
	if (method === "layout.rollback") return { reversed: 3, restored: 2 };
	return { written: 1, skipped: 0 };
};

beforeAll(async () => {
	t = await createTestApp();
	admin = await t.signUp("admin@rollout.dev");
	await claimAdmin(admin);
	orgId = await t.createOrg(admin, "Rollout");
	runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, admin, { slug: "rollout", name: "Rollout", runnerId });
	await t.deps.db.update(project).set({ key: "ROL" }).where(eq(project.id, ws));
	t.deps.links.isOnline = (() => online) as never;
	t.deps.links.protocol = (() => SYNC_V2_PROTOCOL) as never;
	t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		return answer(method, params);
	}) as never;
});
afterAll(() => t.close());

beforeEach(async () => {
	calls.length = 0;
	online = true;
	answer = runnerAnswers;
	await t.deps.db.update(project).set({ layoutVersion: 1, migrationState: "live" }).where(eq(project.id, ws));
	await t.deps.db.delete(orgMigration);
	await t.deps.db.delete(migrationEvent);
});

const row = async () => (await t.deps.db.select({ v: project.layoutVersion, s: project.migrationState }).from(project).where(eq(project.id, ws)))[0]!;
const kinds = async () => (await t.deps.db.select({ kind: migrationEvent.kind }).from(migrationEvent).orderBy(migrationEvent.at)).map((e) => e.kind);
const withMode = (mode: "off" | "rehearse" | "on") => ({ ...t.deps, env: { ...t.deps.env, LAYOUT_V2_MOVE: mode } });

describe("staged enablement", () => {
	test("the instance setting is a kill switch, an org flag overrides it otherwise", () => {
		expect(moveMode("off", "on")).toBe("off");
		expect(moveMode("rehearse", "on")).toBe("on");
		expect(moveMode("on", "off")).toBe("rehearse");
		expect(moveMode("on", null)).toBe("on");
		expect(moveMode("rehearse", null)).toBe("rehearse");
	});

	test("an org turned on is moved by the pass even while the instance only rehearses", async () => {
		await setOrgFlag(t.deps, orgId, "on", admin.id);
		const moves = new LayoutMoves(withMode("rehearse"));
		await moves.pass();
		expect(calls.filter((c) => c.method === "layout.migrate").map((c) => !!c.params.rehearse)).toEqual([true, false]);
		expect(await row()).toEqual({ v: 2, s: "live" });
		expect(await kinds()).toEqual(["enabled", "project_live"]);
	});

	test("an org turned off is only rehearsed while the instance moves", async () => {
		await setOrgFlag(t.deps, orgId, "off", admin.id);
		await new LayoutMoves(withMode("on")).pass();
		expect(calls.filter((c) => c.method === "layout.migrate").map((c) => !!c.params.rehearse)).toEqual([true]);
		expect(await row()).toEqual({ v: 1, s: "live" });
	});

	test("the owner's move route refuses an org that is off, but still rehearses", async () => {
		await setOrgFlag(t.deps, orgId, "off", admin.id);
		const res = await admin.post(`/v1/projects/${ws}/layout/migrate`, {});
		expect(res.status).toBe(409);
		expect((await json(res)).code).toBe("migration_off");
		expect((await admin.post(`/v1/projects/${ws}/layout/migrate`, { rehearse: true })).status).toBe(202);
	});

	test("the flag keeps when it first went live, and records only changes", async () => {
		const first = await setOrgFlag(t.deps, orgId, "on", admin.id);
		await setOrgFlag(t.deps, orgId, "on", admin.id);
		const off = await setOrgFlag(t.deps, orgId, "off", admin.id, "trying");
		expect(off).toMatchObject({ state: "off", mode: moveMode(t.deps.env.LAYOUT_V2_MOVE, "off"), liveAt: first.liveAt });
		expect(await kinds()).toEqual(["enabled", "disabled"]);
	});

	test("PUT /admin/migrations/orgs/{org}/flag takes the slug too", async () => {
		const flag = await okJson(admin.put("/v1/admin/migrations/orgs/rollout/flag", { state: "on", reason: "first org" }));
		expect(flag).toMatchObject({ orgId, state: "on" });
		expect((await admin.put("/v1/admin/migrations/orgs/nobody/flag", { state: "on" })).status).toBe(404);
	});
});

describe("dry run", () => {
	test("lists what would move and what blocks it, and changes nothing", async () => {
		online = false;
		const run = await dryRun(t.deps, orgId);
		const mine = run.orgs.find((o) => o.orgId === orgId)!;
		expect(mine.flag.state).toBe("default");
		expect(mine.projects).toEqual([expect.objectContaining({ id: ws, wouldMove: true, archived: false, layoutVersion: 1 })]);
		expect(mine.blockers.some((b) => b.startsWith("ROL:"))).toBe(true);
		expect(calls).toHaveLength(0);
		expect(await row()).toEqual({ v: 1, s: "live" });
		expect(await kinds()).toEqual([]);
	});

	test("over the admin route, and an online project has no blocker", async () => {
		const run = await okJson(admin.get(`/v1/admin/migrations/dry-run?org=${orgId}`));
		expect(run.orgs).toHaveLength(1);
		expect(run.orgs[0].projects[0].blocker).toBeNull();
	});
});

describe("rollback per org", () => {
	test("turns the org off and puts its projects back on layout 1", async () => {
		await setOrgFlag(t.deps, orgId, "on", admin.id);
		await migrateProjectLayout(t.deps, ws);
		expect(await row()).toEqual({ v: 2, s: "live" });
		await t.deps.db.update(item).set({ bundlePath: ".yard/items/ROL-1.item" }).where(eq(item.projectId, ws));
		calls.length = 0;

		const result = await okJson(admin.post(`/v1/admin/migrations/orgs/${orgId}/rollback`, { reason: "drill" }));
		expect(result.flag).toMatchObject({ orgId, state: "off" });
		expect(result.projects).toEqual([{ id: ws, outcome: "rolled_back", detail: null }]);
		expect(calls.map((c) => c.method)).toEqual(["layout.rollback"]);
		expect(await row()).toEqual({ v: 1, s: "live" });
		expect(await kinds()).toEqual(["enabled", "project_live", "disabled", "rollback"]);
		// The pass leaves it alone now: rehearsals only.
		calls.length = 0;
		await new LayoutMoves(withMode("on")).pass();
		expect(calls.every((c) => c.params.rehearse === true)).toBe(true);
	});

	test("an offline computer is reported with the command to run on it", async () => {
		await t.deps.db.update(project).set({ layoutVersion: 2 }).where(eq(project.id, ws));
		online = false;
		const result = await rollbackOrg(t.deps, orgId, admin.id, "offline drill");
		expect(result.projects[0]).toMatchObject({ outcome: "offline", detail: expect.stringContaining(`yard runner layout rollback ${ws}`) });
		expect(await row()).toEqual({ v: 2, s: "live" });
	});

	test("a project already on v1 is left alone", async () => {
		const result = await rollbackOrg(t.deps, orgId, null, "noop");
		expect(result.projects).toEqual([]);
		expect(calls).toHaveLength(0);
	});

	test("a move that rolls itself back is in the soak record", async () => {
		answer = (method, params) => {
			if (method === "layout.migrate" && !params.rehearse) throw new Error("disk full");
			return runnerAnswers(method, params);
		};
		await migrateProjectLayout(t.deps, ws);
		expect(await kinds()).toContain("move_rolled_back");
		expect((await soakGate(t.deps)).rollbacks).toBe(1);
	});
});

describe("soak gate and cleanup", () => {
	test("is closed today, and every step is refused", async () => {
		const soak = await okJson(admin.get("/v1/admin/migrations/soak"));
		expect(soak.cleanupAllowed).toBe(false);
		expect(soak.soakDays).toBe(30);
		expect(soak.steps.map((s: { id: string }) => s.id)).toEqual(CLEANUP_STEPS.map((d) => d.id));
		for (const step of soak.steps) expect(step.refusals.length).toBeGreaterThan(0);
		const res = await admin.post("/v1/admin/migrations/cleanup/item-legacy-links", { confirm: "item-legacy-links" });
		expect(res.status).toBe(409);
		const err = await json(res);
		expect(err.code).toBe("cleanup_refused");
		expect(err.error).toMatch(/soak gate is closed/);
		expect(err.error).toMatch(/still reads what it removes/);
		expect((await admin.post("/v1/admin/migrations/cleanup/nothing", { confirm: "nothing" })).status).toBe(404);
	});

	test("a rollback restarts the clock", async () => {
		await t.deps.db.insert(migrationEvent).values({ kind: "enabled", orgId, at: new Date(Date.now() - 40 * 86_400_000) });
		expect((await soakGate(t.deps)).checks.find((c) => c.id === "soak_days")!.ok).toBe(true);
		await t.deps.db.insert(migrationEvent).values({ kind: "rollback", orgId, at: new Date(Date.now() - 2 * 86_400_000) });
		const gate = await soakGate(t.deps);
		expect(gate.daysSinceLastRollback).toBe(2);
		expect(gate.checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(expect.arrayContaining(["soak_days", "zero_rollbacks"]));
	});
});

/** A separate instance where every condition holds, so the gate opens: it then drops real columns. */
describe("an open gate", () => {
	let u: TestApp;
	beforeAll(async () => {
		u = await createTestApp();
		const owner = await u.signUp("owner@soak.dev");
		const o = await u.createOrg(owner, "Soak");
		const r = await u.addRunner(o, { version: CLEANUP_MIN_CLI_VERSION, lastSeenAt: new Date() });
		const p = await u.addWorkspace(o, owner, { slug: "soak", name: "Soak", runnerId: r });
		await u.deps.db.update(project).set({ layoutVersion: 2, migrationState: "live" }).where(eq(project.id, p));
		await u.deps.db.update(runner).set({ version: CLEANUP_MIN_CLI_VERSION });
		await u.deps.db.delete(dataMigration).where(inArray(dataMigration.state, ["pending", "running", "failed"]));
		await u.deps.db.insert(migrationEvent).values({ kind: "enabled", orgId: o, at: new Date(Date.now() - 31 * 86_400_000) });
	});
	afterAll(() => u.close());

	test("opens after 30 days without a rollback, every project on v2 and every machine new enough", async () => {
		const soak = await migrationSoak(u.deps);
		expect(soak.checks.filter((c) => !c.ok)).toEqual([]);
		expect(soak.cleanupAllowed).toBe(true);
		// Still refused: this release reads the columns, and the steps go in order.
		expect(soak.steps[0]!.refusals).toEqual(["This release still reads what it removes."]);
		expect(soak.steps[1]!.refusals).toContain("Apply item-legacy-links first.");
	});

	test("runs a step only when confirmed, released and in order, and records it", async () => {
		const ready = { codeReady: new Set(CLEANUP_STEPS.map((d) => d.id)) };
		expect(runCleanupStep(u.deps, "task", { confirm: "task", actor: null }, ready)).rejects.toThrow(/Apply item-legacy-links first/);
		expect(runCleanupStep(u.deps, "item-legacy-links", { confirm: "yes", actor: null }, ready)).rejects.toThrow(/Type item-legacy-links to confirm/);
		const step = await runCleanupStep(u.deps, "item-legacy-links", { confirm: "item-legacy-links", actor: "admin" }, ready);
		expect(step.applied).toBe(true);
		const cols = await u.deps.db.execute(sql`select column_name from information_schema.columns where table_name = 'item' and column_name in ('container_id', 'task_id')`);
		expect((cols as unknown as { rows: unknown[] }).rows ?? cols).toHaveLength(0);
		expect(runCleanupStep(u.deps, "item-legacy-links", { confirm: "item-legacy-links", actor: null }, ready)).rejects.toThrow(/Applied already/);
		const soak = await migrationSoak(u.deps, ready);
		expect(soak.steps[0]).toMatchObject({ applied: true, refusals: ["Applied already."] });
		expect(soak.steps[1]!.refusals).toEqual([]);
	});
});
