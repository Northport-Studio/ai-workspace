/**
 * The backfill of goals from stages to projects, on rows as an older release left them: no data is lost, a planned stage
 * becomes a draft project with its criteria (none of them ticked), a stage with a project keeps it, a running goal comes
 * back running and a person's pause stays, and a second run changes nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, containerCriterion, containerRepo, goal, goalIteration, goalStage, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { BACKFILL_PAUSE, backfillGoals } from "./backfill.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;

const oldGoal = async (slug: string, patch: Partial<typeof goal.$inferInsert> = {}) =>
	(await t.deps.db.insert(goal).values({ workspaceId: wsId, slug, title: slug, statement: `Do ${slug}`, createdBy: alex.id, phase: "build", repos: [{ repoId, branch: "goal/base" }], ...patch }).returning())[0]!;
const dump = async () => JSON.stringify([await t.deps.db.select().from(container).orderBy(container.id), await t.deps.db.select().from(containerCriterion).orderBy(containerCriterion.id), await t.deps.db.select().from(goal).orderBy(goal.id), await t.deps.db.select().from(goalIteration).orderBy(goalIteration.id), await t.deps.db.select().from(goalStage).orderBy(goalStage.id)]);

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await t.deps.db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git" }).returning();
	repoId = rp!.id;
	await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready", head: "1111111" });
}, 60_000);
afterAll(() => t.close());

describe("backfillGoals", () => {
	test("a stage with a project keeps it; a planned stage becomes a draft with its criteria unticked; nothing is lost; a second run changes nothing", async () => {
		const g = await oldGoal("discord", { designRound: 2, designKeptAt: new Date() });
		const [built] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "stage-1", title: "Stage 1: Foundation", instructions: "x", status: "done", agentState: "idle", goalId: g.id, startedBy: alex.id }).returning();
		await t.deps.db.insert(goalStage).values([
			{ goalId: g.id, index: 1, title: "Foundation", state: "done", containerId: built!.id, criteria: [{ text: "Sign in" }], tag: "stage-1" },
			{ goalId: g.id, index: 2, title: "Text chat", state: "planned", criteria: [{ text: "Message list" }, { text: "Threads", note: "Added from your note" }] },
			{ goalId: g.id, index: 3, title: "Voice", state: "planned", criteria: [] },
			{ goalId: g.id, index: 4, title: "Old idea", state: "rolled-back", criteria: [{ text: "Kept anyway" }] },
		]);
		const stagesBefore = await t.deps.db.select().from(goalStage).where(eq(goalStage.goalId, g.id)).orderBy(goalStage.index);

		expect(await backfillGoals(t.deps)).toMatchObject({ goals: 1, drafts: 3, failed: 0 });
		const rows = await t.deps.db.select().from(container).where(eq(container.goalId, g.id)).orderBy(container.goalPosition);
		expect(rows.map((r) => [r.title, r.goalPosition, r.status, r.unstarted, !!r.goalDeferredAt])).toEqual([
			["Stage 1: Foundation", 1, "done", false, false],
			["Text chat", 2, "draft", true, false],
			["Voice", 3, "draft", true, false],
			["Old idea", 4, "draft", true, true],
		]);
		expect(rows[0]!.approvedBy).toBe(alex.id);
		const chatDraft = rows[1]!;
		expect(chatDraft).toMatchObject({ flow: "spec", agentState: "idle", criteriaTotal: 2, criteriaDone: 0, approvedBy: null });
		expect(chatDraft.convertedAt).not.toBeNull();
		expect(chatDraft.instructions).toContain("- [ ] Message list");
		expect(chatDraft.instructions).toContain("- [ ] Threads");
		expect(await t.deps.db.select({ base: containerRepo.base, branch: containerRepo.branch, mode: containerRepo.mode }).from(containerRepo).where(eq(containerRepo.containerId, chatDraft.id))).toEqual([{ base: "origin/goal/base", branch: `ctr/${chatDraft.slug}`, mode: "worktree" }]);

		// Its criteria are rows, and none of them reads as a tick.
		const criteria = await t.deps.db.select().from(containerCriterion).where(eq(containerCriterion.containerId, chatDraft.id)).orderBy(containerCriterion.text);
		expect(criteria.map((c) => [c.text, c.note, c.tickedBy, !!c.revokedAt])).toEqual([["Message list", null, "goal-backfill", true], ["Threads", "Added from your note", "goal-backfill", true]]);
		expect((await t.deps.containers.criteriaList(chatDraft).catch(() => null))?.items?.some((i) => i.ticked) ?? false).toBe(false);

		// The driver does not tell the agent again about a stage it heard was done.
		const told = await t.deps.db.select().from(goalIteration).where(eq(goalIteration.containerId, built!.id));
		expect(told.map((i) => [i.reason, !!i.endedAt])).toEqual([["project-finished", true]]);

		// The old rows and columns are all still there, to recover from.
		expect(await t.deps.db.select().from(goalStage).where(eq(goalStage.goalId, g.id)).orderBy(goalStage.index)).toEqual(stagesBefore);
		const [after] = await t.deps.db.select().from(goal).where(eq(goal.id, g.id));
		expect(after).toMatchObject({ phase: "build", designRound: 2, state: "running", pausedAt: null });
		expect(after!.designKeptAt).not.toBeNull();
		expect(after!.backfilledAt).not.toBeNull();

		const before = await dump();
		expect(await backfillGoals(t.deps)).toMatchObject({ goals: 0, drafts: 0, failed: 0 });
		expect(await dump()).toBe(before);
	}, 30_000);

	test("a person's pause stays; a pause left by a crash is resumed; a goal that was met is done", async () => {
		const pausedAt = new Date();
		const person = await oldGoal("paused", { state: "paused", pausedAt, pausedBy: alex.id });
		const crashed = await oldGoal("crashed", { state: "paused", pausedAt: BACKFILL_PAUSE });
		const met = await oldGoal("met", { phase: "met" });
		await backfillGoals(t.deps);
		const state = async (id: string) => (await t.deps.db.select().from(goal).where(eq(goal.id, id)))[0]!;
		expect(await state(person.id)).toMatchObject({ state: "paused", pausedBy: alex.id, pausedAt });
		expect(await state(crashed.id)).toMatchObject({ state: "running", pausedAt: null });
		expect((await state(met.id)).state).toBe("done");
	}, 30_000);

	test("a goal in decisions carries on with no projects, and two stages of the same name get their own slugs", async () => {
		const decisions = await oldGoal("interview", { phase: "decisions" });
		await backfillGoals(t.deps);
		expect(await t.deps.db.select().from(container).where(eq(container.goalId, decisions.id))).toHaveLength(0);
		expect((await t.deps.db.select().from(goal).where(eq(goal.id, decisions.id)))[0]).toMatchObject({ state: "running" });

		const twins = await oldGoal("twins");
		await t.deps.db.insert(goalStage).values([{ goalId: twins.id, index: 1, title: "Same", criteria: [] }, { goalId: twins.id, index: 2, title: "Same", criteria: [] }]);
		await backfillGoals(t.deps);
		const slugs = (await t.deps.db.select({ slug: container.slug }).from(container).where(eq(container.goalId, twins.id))).map((r) => r.slug);
		expect(new Set(slugs).size).toBe(2);
	}, 30_000);

	test("a conversion that fails leaves the goal paused and unmarked, and the next run finishes it", async () => {
		const g = await oldGoal("flaky");
		await t.deps.db.insert(goalStage).values({ goalId: g.id, index: 1, title: "One", criteria: [] });
		const free = t.deps.containers.freeSlugFor;
		t.deps.containers.freeSlugFor = (async () => {
			throw new Error("boom");
		}) as never;
		const log = console.error;
		console.error = () => {};
		const out = await backfillGoals(t.deps).finally(() => {
			t.deps.containers.freeSlugFor = free;
			console.error = log;
		});
		expect(out.failed).toBe(1);
		const [held] = await t.deps.db.select().from(goal).where(eq(goal.id, g.id));
		expect(held).toMatchObject({ state: "paused", backfilledAt: null });
		expect(await t.deps.db.select().from(container).where(eq(container.goalId, g.id))).toHaveLength(0);
		await backfillGoals(t.deps);
		expect((await t.deps.db.select().from(goal).where(eq(goal.id, g.id)))[0]).toMatchObject({ state: "running" });
		expect(await t.deps.db.select().from(container).where(eq(container.goalId, g.id))).toHaveLength(1);
	}, 30_000);
});
