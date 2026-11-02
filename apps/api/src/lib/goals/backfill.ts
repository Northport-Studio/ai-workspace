/**
 * A goal's stages become its list of projects (decision D4). Runs at start-up because it needs code, before the driver
 * starts. A stage with a project keeps it through `goal_id`. A planned stage becomes a draft project with its criteria,
 * with no directory or box until it starts (`Containers.start` provisions it, as for an old chat). Nothing is deleted:
 * `goal_stage` and the old columns of `goal` stay, unread after this, so the data can be recovered, and design rounds'
 * files stay in `goals/<slug>/design/`. `goal.backfilled_at` marks a goal done, so running it twice changes nothing.
 *
 * A running goal is paused for its conversion. The pause is committed first, so another process's driver leaves it
 * alone; the resume commits with the conversion, so a crash between them is picked up on the next start (the pause's
 * stamp tells it from a person's). A conversion that fails leaves its goal paused and unmarked, tried at the next start.
 */
import { containerBranch } from "@yard/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { container, containerCriterion, containerRepo, goal, goalIteration, goalStage, repo, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

type GoalRow = typeof goal.$inferSelect;
type StageRow = typeof goalStage.$inferSelect;
type Tx = Parameters<Parameters<AppDeps["db"]["transaction"]>[0]>[0];

/** `paused_at` of a goal paused for its backfill: no person's pause has it. */
export const BACKFILL_PAUSE = new Date(0);

/** A planned stage's project's plan: what it builds and its criteria, as the spec it starts from. */
export function stagePlan(g: Pick<GoalRow, "title" | "statement">, stage: Pick<StageRow, "title" | "criteria">): string {
	const criteria = stage.criteria.map((c) => `- [ ] ${c.text}`).join("\n") || "- [ ] It works end to end, and its checks pass.";
	return `# ${stage.title}\n\n## Goal\n\nPart of the goal “${g.title}”: ${g.statement.trim().split("\n")[0]}\n\nBuild what these criteria ask, within the goal's decisions and limits.\n\n## Plan\n\nPlan the steps yourself in \`.yard/progress.md\`, small enough that each one ends in a commit that builds and runs.\n\n## Acceptance criteria\n\n${criteria}\n`;
}

export async function backfillGoals(deps: AppDeps): Promise<{ goals: number; drafts: number; failed: number }> {
	const { db } = deps;
	const rows = await db.select().from(goal).where(isNull(goal.backfilledAt));
	const out = { goals: 0, drafts: 0, failed: 0 };
	for (const row of rows) {
		const ours = row.state === "running";
		if (ours) await db.update(goal).set({ state: "paused", pausedAt: BACKFILL_PAUSE, pausedBy: null }).where(and(eq(goal.id, row.id), eq(goal.state, "running")));
		try {
			const drafts = await convert(deps, row.id);
			if (drafts !== null) {
				out.goals++;
				out.drafts += drafts;
			}
		} catch (err) {
			out.failed++;
			console.error(JSON.stringify({ tag: "goal_backfill_failed", goalId: row.id, error: String(err), stack: (err as Error).stack }));
		}
	}
	if (rows.length) console.log(JSON.stringify({ tag: "goals_backfilled", ...out }));
	return out;
}

/** Converts one goal in one transaction; null when another process got there first. */
async function convert(deps: AppDeps, goalId: string): Promise<number | null> {
	// Picked first: a slug's lookup uses its own connection, which must not wait on this transaction.
	const [place] = await deps.db.select({ workspaceId: goal.workspaceId }).from(goal).where(eq(goal.id, goalId));
	const slugs = new Map<string, string>();
	const taken = new Set<string>();
	for (const stage of place ? await deps.db.select().from(goalStage).where(eq(goalStage.goalId, goalId)).orderBy(goalStage.index) : []) {
		const free = await deps.containers.freeSlugFor(place!.workspaceId, stage.title);
		let slug = free;
		for (let n = 2; taken.has(slug); n++) slug = `${free}-${n}`;
		taken.add(slug);
		slugs.set(stage.id, slug);
	}
	return deps.db.transaction(async (tx) => {
		// Holds another process's backfill of this goal until this one commits; it then finds it marked.
		const [row] = await tx.select().from(goal).where(eq(goal.id, goalId)).for("update");
		if (!row || row.backfilledAt) return null;
		const stages = await tx.select().from(goalStage).where(eq(goalStage.goalId, row.id)).orderBy(goalStage.index);
		const now = new Date();
		let drafts = 0;
		let lastIndex = (await tx.select({ n: sql<number>`coalesce(max(${goalIteration.index}), 0)::int` }).from(goalIteration).where(eq(goalIteration.goalId, row.id)))[0]?.n ?? 0;
		for (const stage of stages) {
			const [kept] = stage.containerId ? await tx.select().from(container).where(eq(container.id, stage.containerId)) : [];
			if (kept) {
				const rolledBack = stage.state === "rolled-back";
				// A project a goal's pause stopped starts again on Resume, as the stage's would have.
				const stopped = stage.state === "paused" && kept.status === "draft";
				await tx.update(container).set({ goalId: row.id, goalPosition: stage.index, approvedBy: kept.startedBy ?? row.createdBy, ...(rolledBack ? { goalDeferredAt: now } : {}), ...(stopped ? { unstarted: true } : {}) }).where(eq(container.id, kept.id));
				// The agent heard about a stage that was done: the driver does not tell it again.
				if (stage.state === "done") await tx.insert(goalIteration).values({ goalId: row.id, index: ++lastIndex, reason: "project-finished", detail: `${stage.title} was done before the goal became a list of projects`, containerId: kept.id, phase: "build", startedAt: now, endedAt: now, outcome: "progress" });
				continue;
			}
			await addDraft(tx, row, stage, slugs.get(stage.id)!, now);
			drafts++;
		}
		const wasOurs = row.state === "paused" && row.pausedAt?.getTime() === BACKFILL_PAUSE.getTime();
		const met = row.phase === "met" && row.state !== "paused";
		await tx.update(goal).set({ backfilledAt: now, ...(wasOurs ? { state: row.phase === "met" ? ("done" as const) : ("running" as const), pausedAt: null, pausedBy: null } : met ? { state: "done" as const } : {}) }).where(eq(goal.id, row.id));
		return drafts;
	});
}

/**
 * A stage with no project as a draft: on the goal's repositories at its branches, its plan the stage's spec. Its criteria
 * are in that spec, which is what counts them; each also gets a `container_criterion` row, revoked since nobody ticked it
 * (a row that is not revoked reads as a tick). A stage that was done or rolled back keeps its place without coming back
 * as work: closed, or put off.
 */
async function addDraft(tx: Tx, row: GoalRow, stage: StageRow, slug: string, now: Date): Promise<void> {
	const mounted = row.repos.length ? await tx.select({ repoId: repo.id, defaultBranch: repo.defaultBranch, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, row.workspaceId)) : [];
	const [made] = await tx
		.insert(container)
		.values({
			workspaceId: row.workspaceId,
			slug,
			title: stage.title.slice(0, 80),
			instructions: stagePlan(row, stage),
			flow: "spec",
			status: "draft",
			agentState: "idle",
			createdBy: row.createdBy,
			unstarted: true,
			namedAt: now,
			convertedAt: now,
			goalId: row.id,
			goalPosition: stage.index,
			criteriaTotal: stage.criteria.length,
			...(stage.state === "done" ? { closedAt: stage.doneAt ?? now } : {}),
			...(stage.state === "rolled-back" ? { goalDeferredAt: now } : {}),
		})
		.returning({ id: container.id });
	const links = row.repos.flatMap((r) => {
		const found = mounted.find((m) => m.repoId === r.repoId);
		if (!found) return [];
		const from = r.branch ?? found.branch ?? found.defaultBranch;
		return [{ containerId: made!.id, repoId: r.repoId, mode: found.readOnly ? ("readonly" as const) : ("worktree" as const), branch: found.readOnly ? from : containerBranch(slug), base: `origin/${from}` }];
	});
	if (links.length) await tx.insert(containerRepo).values(links);
	const criteria = [...new Map(stage.criteria.map((c) => [c.text, c])).values()];
	if (criteria.length) await tx.insert(containerCriterion).values(criteria.map((c) => ({ containerId: made!.id, text: c.text, tickedBy: "goal-backfill", note: c.note ?? null, revokedAt: now }))).onConflictDoNothing();
}
