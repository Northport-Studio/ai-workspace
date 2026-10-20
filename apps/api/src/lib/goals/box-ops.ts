import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import type { GoalIteration } from "@yard/shared/contract";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { goal, repo, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { GoalRow } from "./goals.ts";

type GoalOp = Extract<BoxCliOp, { op: `goal.${string}` }>;

/** An iteration as `yard goal` prints it. */
const iterationLine = (i: GoalIteration) => ({ index: i.index, reason: i.reason, detail: i.detail, running: i.running, outcome: i.outcome, summary: i.summary });

export const isGoalOp = (request: BoxCliOp): request is GoalOp => request.op.startsWith("goal.");

/**
 * `yard goal …` in a box. The goal is the one whose chat the turn runs in, else the one named by its slug (a terminal
 * in the workspace's box). A stage project's box may read its goal (`show`) and change nothing else of it.
 */
export async function goalBoxOp(deps: AppDeps, caller: { workspaceId: string; role: WorkspaceRole; userId: string; kind: string; ref: string; container: string | null }, request: GoalOp): Promise<unknown> {
	const { db, chats } = deps;
	const goals = chats.goals;
	let row: GoalRow | null = null;
	if (caller.container) {
		const ctr = await deps.containers.bySlug(caller.workspaceId, caller.container);
		const of = ctr ? await goals.ofContainer(ctr.id) : null;
		if (!of) throw new RequestError(404, "goal_not_found", "This project builds no stage of a goal.");
		if (request.op !== "goal.show") throw new RequestError(403, "forbidden", "A stage's project reads its goal; the goal's own agent changes it.");
		row = of.goal;
	} else if (request.goal) {
		row = (await db.select().from(goal).where(and(eq(goal.workspaceId, caller.workspaceId), eq(goal.slug, request.goal))))[0] ?? null;
	} else if (caller.kind === "turn") {
		const chatId = chats.chatOfTurn(caller.ref);
		const chatRow = chatId ? await chats.byId(chatId) : null;
		row = chatRow ? await goals.ofChat(chatRow) : null;
	}
	if (!row || row.closedAt) throw new RequestError(404, "goal_not_found", request.goal ? `There is no open goal ${request.goal} in this workspace.` : "This turn is not a goal's agent: name the goal with --goal <slug>.");
	if (request.op !== "goal.show" && !canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its goals.");
	const turnId = caller.kind === "turn" ? caller.ref : null;

	switch (request.op) {
		case "goal.show": {
			const g = await goals.get(row.id);
			return {
				slug: g.slug,
				title: g.title,
				statement: g.statement,
				phase: g.phase,
				state: g.state,
				autonomy: g.autonomy,
				alwaysAsk: g.alwaysAsk.map((a) => a.label),
				repos: g.repos.map((r) => `${r.slug}${r.branch ? `@${r.branch}` : ""}`),
				health: g.health,
				design: { round: g.designRound, kept: !!g.designKeptAt },
				decisions: g.decisions ? { total: g.decisions.total, decided: g.decisions.decided, open: g.decisions.open, limits: g.decisions.limitRows.map((l) => `${l.key}: ${l.value}`) } : null,
				stages: g.stages.map((s) => ({ index: s.index, title: s.title, state: s.state, criteria: s.criteria.map((c) => c.text), project: s.containerSlug, branch: s.branch, tag: s.tag })),
				waitingFor: g.waitingFor,
				iterations: g.iterations.slice(0, 5).map(iterationLine),
			};
		}
		case "goal.iteration": {
			const g = await goals.get(row.id);
			return { iteration: g.iteration ? iterationLine(g.iteration) : null, waitingFor: g.waitingFor, stalls: g.stalls };
		}
		case "goal.phase":
			await goals.set(row.id, { phase: request.phase });
			return { phase: request.phase };
		case "goal.plan": {
			const change = await goals.setPlan(row, request.plan, { turnId, note: "Added from your note" });
			return { changed: !!change, diff: change?.diff ?? [] };
		}
		case "goal.section": {
			const change = await goals.addedSection(row, request.heading, turnId);
			return { recorded: change.id };
		}
		case "goal.update":
			await goals.set(row.id, { health: request.health, healthText: request.text, healthAt: new Date() });
			return { health: request.health };
		case "goal.design":
			await goals.set(row.id, { designRound: request.round, phase: "design", designRoundAt: new Date(), ...(request.round !== row.designRound ? { designKeptAt: null } : {}) });
			return { round: request.round };
		case "goal.repo": {
			const [found] = await db.select({ id: repo.id }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, row.workspaceId), eq(repo.slug, request.repo)));
			if (!found) throw new RequestError(404, "repo_not_found", `No repository ${request.repo} is mounted in this workspace (yard repo list shows them).`);
			const repos = [...row.repos.filter((r) => r.repoId !== found.id), { repoId: found.id, branch: request.branch || null }];
			await goals.set(row.id, { repos });
			return { repos: repos.length };
		}
		case "goal.stage.start":
			return goals.stages.start(row, request.index, caller.userId);
		case "goal.stage.done":
			return goals.stages.done(row, request.index, request.tag ?? null);
	}
}
