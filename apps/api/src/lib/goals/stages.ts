import { RequestError } from "@yard/shared";
import { CreateContainerBody } from "@yard/shared/contract";
import { and, eq, inArray } from "drizzle-orm";
import { container, containerRepo, goal, goalStage, repo, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { githubRest } from "../github/rest.ts";
import type { GoalRow, Goals } from "./goals.ts";

type StageRow = typeof goalStage.$inferSelect;
type UserRef = { id: string; name: string; email: string };

/** How often a pause looks at the stage's progress while it waits for the step to end, and how long it waits at most. */
const PAUSE_POLL_MS = 5_000;
const PAUSE_WAIT_MS = 10 * 60_000;

/** The tag a stage's checkpoint gets on the commit it merged as. */
export const stageTag = (index: number): string => `stage-${index}`;

/** The steps of a project's progress file that are done. */
const stepsDone = (progress: (typeof container.$inferSelect)["progress"]): number => progress?.phases.flatMap((p) => p.steps).filter((s) => s.status === "done").length ?? 0;

/** A stage's project's spec: what the stage builds, its criteria as acceptance criteria, and where the goal's decisions are. */
export function stageSpec(g: Pick<GoalRow, "title" | "statement">, stage: Pick<StageRow, "index" | "title" | "criteria">, docFile: string | null): string {
	const criteria = stage.criteria.map((c) => `- [ ] ${c.text}`).join("\n") || "- [ ] The stage works end to end, and its checks pass.";
	return `# Stage ${stage.index}: ${stage.title}

## Goal

Stage ${stage.index} of the goal “${g.title}”: ${g.statement.trim().split("\n")[0]}

Build what this stage's criteria ask, within the goal's decisions and limits${docFile ? ` (goal.md: \`~/${docFile}\` in the workspace home, read-only for you)` : ""}. Follow the design the goal kept when this stage has UI.

## Plan

Plan the steps yourself in \`.yard/progress.md\`, small enough that each one ends in a commit that builds and runs. Commit after every step: the goal can be paused after any step, and it picks up at the next one.

## Acceptance criteria

${criteria}

## Out of scope

- Anything a later stage of the goal builds.
- Changing the goal's decisions or limits: ask in the chat instead.
`;
}

/**
 * The stages of goals: each is an ordinary project (`container.goalId`, `goalStageId`), started by the goal's agent
 * (`yard goal stage start`). A stage is done when its project's pull requests are merged: its checkpoint is a tag
 * `stage-<n>` on the merged commit. Pausing a goal stops its stage after the step it is on; resuming carries it on.
 */
export class Stages {
	/** Pauses waiting for a step to end, by goal. */
	private readonly waiting = new Map<string, ReturnType<typeof setInterval>>();

	constructor(
		private readonly deps: AppDeps,
		private readonly goals: Goals,
	) {}

	install(): void {
		this.goals.paused.push((row, actor) => this.pause(row, actor));
		this.goals.resumed.push((row, actor) => this.resume(row, actor));
	}

	private async stage(goalId: string, index: number): Promise<StageRow> {
		const [row] = await this.deps.db.select().from(goalStage).where(and(eq(goalStage.goalId, goalId), eq(goalStage.index, index)));
		if (!row) throw new RequestError(404, "stage_not_found", `The goal has no stage ${index}: write the plan first (yard goal plan).`);
		return row;
	}

	private async person(id: string | null): Promise<UserRef | null> {
		if (!id) return null;
		const [row] = await this.deps.db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, id));
		return row ?? null;
	}

	/**
	 * Starts a stage: a project on the goal's repositories with the stage's spec, working at once (flow `direct`). Its
	 * project is listed under Work like any other. Starting one that has its project answers that one.
	 */
	async start(g: GoalRow, index: number, userId: string): Promise<{ project: string; title: string }> {
		const { db, containers } = this.deps;
		if (g.state === "paused") throw new RequestError(409, "goal_paused", "The goal is paused: a stage starts once it is resumed.");
		const stage = await this.stage(g.id, index);
		if (stage.containerId) {
			const [ctr] = await db.select().from(container).where(eq(container.id, stage.containerId));
			if (ctr && !ctr.closedAt) return { project: ctr.slug, title: ctr.title };
		}
		// A design round under review comes first: the stages build from the design once it is kept.
		if (g.designRound > 0 && !g.designKeptAt) throw new RequestError(409, "design_not_kept", `Round ${g.designRound} of the design waits for review: a stage starts once the person keeps it ("Keep this design").`);
		if (!g.repos.length) throw new RequestError(409, "goal_has_no_repo", "The goal builds in no repository yet: ask the person which one (or offer a monorepo), then run yard goal repo <repo>.");
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, g.workspaceId));
		const actor = (await this.person(userId)) ?? (await this.person(g.createdBy));
		if (!ws || !actor) throw new RequestError(404, "goal_not_found");
		const doc = await this.goals.docPlace(g);
		const body = CreateContainerBody.parse({
			title: `Stage ${index}: ${stage.title}`.slice(0, 80),
			instructions: stageSpec(g, stage, doc?.file ?? null),
			flow: "direct",
			repos: g.repos.map((r) => ({ repoId: r.repoId, mode: "worktree", ...(r.branch ? { base: r.branch } : {}) })),
			...(doc && g.boardId ? { linkedItems: [{ kind: "doc", id: doc.docId, label: doc.title, boardId: g.boardId }] } : {}),
		});
		const made = await containers.create(ws, actor, body, { instructionsAsSpec: true });
		await db.update(container).set({ goalId: g.id, goalStageId: stage.id }).where(eq(container.id, made.id));
		await db.update(goalStage).set({ containerId: made.id, state: "building", pausedAtStep: null }).where(eq(goalStage.id, stage.id));
		await db.update(goal).set({ phase: "build" }).where(eq(goal.id, g.id));
		this.goals.changed(g.workspaceId, g.id);
		return { project: made.slug, title: made.title };
	}

	/**
	 * Marks a stage done: its checkpoint is the tag (`stage-<n>` unless named) on the commit its pull request merged as,
	 * made on GitHub with the goal's creator's token when it can be. Without one, the stage is done without a tag.
	 */
	async done(g: GoalRow, index: number, tag: string | null): Promise<{ tag: string | null; commit: string | null }> {
		const stage = await this.stage(g.id, index);
		return this.checkpoint(g, stage, tag ?? stageTag(index));
	}

	private async checkpoint(g: GoalRow, stage: StageRow, tag: string): Promise<{ tag: string | null; commit: string | null }> {
		const { db, env, githubUsers } = this.deps;
		let commit: string | null = null;
		let tagged: string | null = null;
		const links = stage.containerId ? await db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(eq(containerRepo.containerId, stage.containerId)) : [];
		const merged = links.find((l) => l.link.prState === "merged" && l.link.prNumber);
		const token = g.createdBy ? await githubUsers.token(g.createdBy).catch(() => null) : null;
		if (merged && token) {
			try {
				const pull = await githubRest<{ merge_commit_sha?: string | null }>(env, `/repos/${merged.repo.fullName}/pulls/${merged.link.prNumber}`, { token });
				commit = pull.merge_commit_sha ?? null;
				if (commit) {
					await githubRest(env, `/repos/${merged.repo.fullName}/git/refs`, { token, method: "POST", body: { ref: `refs/tags/${tag}`, sha: commit } }).catch(async () => {
						// Tagged before (a stage done twice): the tag is moved to this commit.
						await githubRest(env, `/repos/${merged.repo.fullName}/git/refs/tags/${tag}`, { token, method: "PATCH", body: { sha: commit, force: true } });
					});
					tagged = tag;
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "goal_stage_tag_failed", goalId: g.id, stage: stage.index, error: String(err) }));
			}
		}
		await db.update(goalStage).set({ state: "done", doneAt: new Date(), tag: tagged, commit: commit?.slice(0, 40) ?? null, pausedAtStep: null }).where(eq(goalStage.id, stage.id));
		this.goals.changed(g.workspaceId, g.id);
		return { tag: tagged, commit };
	}

	/** A building stage whose project's pull requests are all merged is done: its checkpoint is made then. */
	async sync(g: GoalRow): Promise<void> {
		const { db } = this.deps;
		const building = await db.select().from(goalStage).where(and(eq(goalStage.goalId, g.id), inArray(goalStage.state, ["building", "paused"])));
		for (const stage of building) {
			if (!stage.containerId) continue;
			const links = await db.select({ prState: containerRepo.prState, mode: containerRepo.mode }).from(containerRepo).where(eq(containerRepo.containerId, stage.containerId));
			const own = links.filter((l) => l.mode === "worktree");
			if (own.length && own.every((l) => l.prState === "merged")) await this.checkpoint(g, stage, stageTag(stage.index));
		}
	}

	/**
	 * Merge: a stage whose project is done goes into the workspace's merge queue as the person who pressed it (the queue
	 * pushes, opens the pull requests and merges them). The goal checkpoints it once merged.
	 */
	async merge(g: GoalRow, index: number, ws: typeof workspace.$inferSelect, actor: UserRef): Promise<void> {
		const stage = await this.stage(g.id, index);
		if (stage.state !== "building" && stage.state !== "paused") throw new RequestError(409, "stage_not_building", "Only the stage being built can be merged.");
		if (!stage.containerId) throw new RequestError(409, "stage_not_built", "This stage has no project yet.");
		const { skipped } = await this.deps.mergeQueue.enqueue(ws, [stage.containerId], actor, { method: "squash", closeAfter: false });
		if (skipped.length) throw new RequestError(409, "stage_not_mergeable", skipped[0]!.reason);
		this.goals.changed(g.workspaceId, g.id);
	}

	/** "Run this stage": a project on the stage's tag (or its branch, before it has one), not started, with its apps to run. */
	async run(g: GoalRow, index: number, actor: UserRef): Promise<{ containerId: string; slug: string }> {
		const { db, containers } = this.deps;
		const stage = await this.stage(g.id, index);
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, g.workspaceId));
		if (!ws) throw new RequestError(404, "goal_not_found");
		const base = stage.tag ?? null;
		if (!base && stage.containerId) {
			const [ctr] = await db.select().from(container).where(eq(container.id, stage.containerId));
			if (ctr && !ctr.closedAt) return { containerId: ctr.id, slug: ctr.slug };
		}
		if (!base) throw new RequestError(409, "stage_not_built", "This stage has no checkpoint to run yet.");
		const body = CreateContainerBody.parse({
			title: `Run stage ${index}: ${stage.title}`.slice(0, 80),
			instructions: `Run stage ${index} of the goal “${g.title}” as it was at its checkpoint (tag ${base}), with its apps. Change nothing unless asked.`,
			flow: "direct",
			start: false,
			repos: g.repos.map((r) => ({ repoId: r.repoId, mode: "worktree", base })),
		});
		const made = await containers.create(ws, actor, body);
		return { containerId: made.id, slug: made.slug };
	}

	/**
	 * Rolls a goal back to a stage: the later stages are marked rolled back (their branches and projects stay as they
	 * are), and the agent plans the next stage from this one's checkpoint. Nothing is force-pushed and `main` is not
	 * rewritten.
	 */
	async rollback(g: GoalRow, index: number, actor: UserRef): Promise<void> {
		const { db } = this.deps;
		const stage = await this.stage(g.id, index);
		if (stage.state !== "done") throw new RequestError(409, "stage_not_done", "Only a stage that is done can be rolled back to.");
		const later = (await db.select().from(goalStage).where(eq(goalStage.goalId, g.id))).filter((s) => s.index > index && s.state !== "rolled-back");
		for (const s of later) {
			if (s.state === "building" && s.containerId) {
				const [ctr] = await db.select().from(container).where(eq(container.id, s.containerId));
				if (ctr) await this.deps.containers.stop(ctr).catch(() => {});
			}
			await db.update(goalStage).set({ state: "rolled-back" }).where(eq(goalStage.id, s.id));
		}
		this.goals.changed(g.workspaceId, g.id);
		await this.goals.tell(
			g,
			actor,
			`Roll back to stage ${index} (${stage.title}): ${later.length ? `stages ${later.map((s) => s.index).join(", ")} are rolled back; their projects and branches stay as they are.` : "no later stage was started."} Plan the next stage again from the checkpoint ${stage.tag ?? `of stage ${index}`} with yard goal plan, then start it. Do not rewrite or force-push main.`,
		);
	}

	/** Puts a note about a stage into the goal's chat: the agent plans around it. */
	async feedback(g: GoalRow, index: number, actor: UserRef, text: string): Promise<void> {
		const stage = await this.stage(g.id, index);
		await this.goals.tell(g, actor, `Feedback on stage ${index} (${stage.title}):\n\n${text.trim()}`);
	}

	/**
	 * The goal was paused: a stage being built stops after the step it is on. Its progress is watched until one more
	 * step is done (or `PAUSE_WAIT_MS` passed), then its turn is stopped. Its apps and preview keep running.
	 */
	private async pause(g: GoalRow, _actor: UserRef): Promise<void> {
		const { db } = this.deps;
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, g.id), eq(goalStage.state, "building")));
		if (!stage?.containerId) return;
		const [ctr] = await db.select().from(container).where(eq(container.id, stage.containerId));
		if (!ctr) return;
		const at = stepsDone(ctr.progress);
		await db.update(goalStage).set({ state: "paused", pausedAtStep: at }).where(eq(goalStage.id, stage.id));
		if (ctr.agentState !== "running") return;
		const until = Date.now() + PAUSE_WAIT_MS;
		this.stopWaiting(g.id);
		const timer = setInterval(() => {
			void (async () => {
				const [now] = await db.select().from(container).where(eq(container.id, ctr.id));
				const [still] = await db.select({ state: goal.state }).from(goal).where(eq(goal.id, g.id));
				if (!now || still?.state !== "paused") return this.stopWaiting(g.id);
				const done = stepsDone(now.progress);
				if (done <= at && now.agentState === "running" && Date.now() < until) return;
				this.stopWaiting(g.id);
				if (now.agentState === "running") await this.deps.containers.stop(now);
				await db.update(goalStage).set({ pausedAtStep: done }).where(eq(goalStage.id, stage.id));
				this.goals.changed(g.workspaceId, g.id);
			})().catch((err) => console.error(JSON.stringify({ tag: "goal_pause_watch_failed", goalId: g.id, error: String(err) })));
		}, PAUSE_POLL_MS);
		timer.unref?.();
		this.waiting.set(g.id, timer);
	}

	private stopWaiting(goalId: string): void {
		const timer = this.waiting.get(goalId);
		if (timer) clearInterval(timer);
		this.waiting.delete(goalId);
	}

	/** The goal was resumed: a paused stage carries on at the step after the one it stopped at. */
	private async resume(g: GoalRow, actor: UserRef): Promise<void> {
		const { db, containers } = this.deps;
		this.stopWaiting(g.id);
		const [stage] = await db.select().from(goalStage).where(and(eq(goalStage.goalId, g.id), eq(goalStage.state, "paused")));
		if (!stage) return;
		await db.update(goalStage).set({ state: "building" }).where(eq(goalStage.id, stage.id));
		if (!stage.containerId) return;
		const [ctr] = await db.select().from(container).where(eq(container.id, stage.containerId));
		// Still at work (the pause came while it finished its step): nothing to start.
		if (!ctr || ctr.agentState === "running" || ctr.closedAt) return;
		await containers.start(ctr, actor, {}).catch((err) => console.error(JSON.stringify({ tag: "goal_stage_resume_failed", goalId: g.id, error: String(err) })));
	}
}
