import { z } from "zod";
import { CONTEXT_LIMIT, ContextEntity, ContextPath } from "./context.ts";
import { AgentChoice, BlockRef, ChatContextCanvas, ChatContextDoc } from "./agent.ts";
import { AppSpec, ResolvedApp } from "./apps.ts";

/**
 * A goal: one sentence ("Build my own Discord") that an agent carries to the end. It interviews the person into a
 * decision document (goal.md, a doc of the workspace), designs, then builds in stages, each an ordinary project that ends on
 * a checkpoint you can run. The goal's chat (`chatId`) is its agent: notes written there change the plan.
 */

/** `ask`: every open decision waits for the person. `autopilot`: the agent decides and writes it down as assumed. */
export const GoalAutonomy = z.enum(["ask", "autopilot"]);
export type GoalAutonomy = z.infer<typeof GoalAutonomy>;

/** Where the goal is: the five steps of its strip. */
export const GoalPhase = z.enum(["goal", "decisions", "design", "build", "met"]);
export type GoalPhase = z.infer<typeof GoalPhase>;

/** `waiting`: the agent waits for the person (a question, an approval). `paused`: someone paused it. */
export const GoalState = z.enum(["running", "waiting", "paused", "done", "error"]);
export type GoalState = z.infer<typeof GoalState>;

export const GoalHealth = z.enum(["on-track", "at-risk", "off-track"]);
export type GoalHealth = z.infer<typeof GoalHealth>;

/** What the agent always asks about, also on autopilot. `amount`: the monthly spend for `spend`. */
export const GoalAlwaysAsk = z
	.object({
		kind: z.enum(["apps", "secrets", "delete-data", "spend", "merge", "custom"]),
		label: z.string().trim().min(1).max(80),
		amount: z.number().int().positive().max(1_000_000).optional(),
	})
	.meta({ id: "GoalAlwaysAsk" });
export type GoalAlwaysAsk = z.infer<typeof GoalAlwaysAsk>;

/** What a new goal always asks about unless the person changes it. */
export const DEFAULT_ALWAYS_ASK: GoalAlwaysAsk[] = [
	{ kind: "apps", label: "App and domain changes" },
	{ kind: "secrets", label: "New secrets" },
	{ kind: "delete-data", label: "Deleting data" },
	{ kind: "spend", label: "Over €100 a month", amount: 100 },
];

/** Offered under "Always asks", not on by default: with it, a finished stage waits for the person's Merge, also on autopilot. */
export const MERGE_ALWAYS_ASK: GoalAlwaysAsk = { kind: "merge", label: "Merging a stage into the base branch" };

/**
 * Why an iteration of a goal started: its first turn, the driver carrying it on (`continue`), the person answering or
 * writing a note, the design kept (or, on autopilot, a day without comments), a stage started, finished, merged or
 * stuck, app changes settled, a resume, the last check before the goal is met (`verify`), or Try again (`retry`).
 */
export const GOAL_WAKE_REASONS = ["first", "continue", "answered", "note", "design-kept", "design-timeout", "stage-start", "stage-finished", "stage-merged", "stage-stuck", "apps-applied", "resumed", "verify", "retry"] as const;
export const GoalWakeReason = z.enum(GOAL_WAKE_REASONS);
export type GoalWakeReason = z.infer<typeof GoalWakeReason>;

/** How an iteration ended: it moved the goal on, it waits for the person, it changed nothing, or its turn failed. */
export const GoalIterationOutcome = z.enum(["progress", "waiting", "no-change", "error"]);
export type GoalIterationOutcome = z.infer<typeof GoalIterationOutcome>;

/** One step the goal was taken on: what woke it, what the turn did, and how it ended. `running`: not ended yet. */
export const GoalIteration = z
	.object({
		id: z.string(),
		index: z.number().int(),
		reason: GoalWakeReason,
		detail: z.string().nullable(),
		phase: GoalPhase,
		summary: z.string().nullable(),
		startedAt: z.string(),
		endedAt: z.string().nullable(),
		outcome: GoalIterationOutcome.nullable(),
		running: z.boolean(),
	})
	.meta({ id: "GoalIteration" });
export type GoalIteration = z.infer<typeof GoalIteration>;

/**
 * What keeps the goal from its next iteration: a question, app changes, a design to review, a stage to merge, a stage
 * project's question, a pause, the spend always-asked about, three iterations that changed nothing (`stuck`), or
 * nothing left (`met`). Null: it is working, or about to.
 */
export const GoalWaitingFor = z.enum(["question", "apps", "design", "merge", "stage-question", "paused", "always-ask", "stuck", "met"]);
export type GoalWaitingFor = z.infer<typeof GoalWaitingFor>;

export const GoalStageState = z.enum(["planned", "building", "paused", "done", "rolled-back"]);
export type GoalStageState = z.infer<typeof GoalStageState>;

/** A criterion of a stage. `addedAt` and `note`: it came in later, from a note in the chat ("Added from your note at 13:12"). */
export const GoalCriterion = z
	.object({ text: z.string().trim().min(1).max(500), addedAt: z.string().nullable().optional(), note: z.string().max(200).nullable().optional() })
	.meta({ id: "GoalCriterion" });
export type GoalCriterion = z.infer<typeof GoalCriterion>;

export const GoalStage = z
	.object({
		id: z.string(),
		/** 1-based. */
		index: z.number().int(),
		title: z.string(),
		state: GoalStageState,
		criteria: z.array(GoalCriterion),
		/** The stage's criteria its project has ticked. */
		criteriaDone: z.number().int(),
		/** The stage's project, once it started. */
		containerId: z.string().nullable(),
		containerSlug: z.string().nullable(),
		containerTitle: z.string().nullable(),
		branch: z.string().nullable(),
		/** The checkpoint: a git tag on the merged commit. */
		tag: z.string().nullable(),
		commit: z.string().nullable(),
		doneAt: z.string().nullable(),
		/** The step of the project's progress it was paused after. */
		pausedAtStep: z.number().int().nullable(),
		/** The project's progress: steps done of all, and the one in progress. */
		stepsDone: z.number().int().nullable(),
		stepsTotal: z.number().int().nullable(),
		currentStep: z.string().nullable(),
	})
	.meta({ id: "GoalStage" });
export type GoalStage = z.infer<typeof GoalStage>;

/** A line of a change's diff: `+` added, `-` removed, `~` changed. */
export const GoalDiffLine = z.object({ op: z.enum(["+", "-", "~"]), text: z.string().max(500) }).meta({ id: "GoalDiffLine" });
export type GoalDiffLine = z.infer<typeof GoalDiffLine>;

/** A change the agent made from a chat message that the person can take back: a plan change, or a section it added to goal.md. */
export const GoalChange = z
	.object({
		id: z.string(),
		kind: z.enum(["plan", "section"]),
		summary: z.string(),
		diff: z.array(GoalDiffLine),
		/** For a section: its heading. */
		heading: z.string().nullable(),
		chatMessageId: z.string().nullable(),
		createdAt: z.string(),
		undoneAt: z.string().nullable(),
	})
	.meta({ id: "GoalChange" });
export type GoalChange = z.infer<typeof GoalChange>;

export const DecisionStateDto = z.enum(["you", "recommended", "assumed", "open", "limit"]);

export const GoalDecision = z
	.object({ section: z.string(), key: z.string(), value: z.string(), state: DecisionStateDto, why: z.string() })
	.meta({ id: "GoalDecision" });
export type GoalDecision = z.infer<typeof GoalDecision>;

/** `Low` under half decided, `Fair` under three quarters, `Good` under nine tenths, else `High`. */
export const GoalConfidence = z.enum(["Low", "Fair", "Good", "High"]);
export type GoalConfidence = z.infer<typeof GoalConfidence>;

/** What goal.md's Decisions blocks say, counted. Decided: you, recommended, assumed. Limits are counted apart. */
export const GoalDecisions = z
	.object({
		total: z.number().int(),
		decided: z.number().int(),
		open: z.number().int(),
		limits: z.number().int(),
		/** decided / (total - limits), 0..1. */
		readiness: z.number(),
		confidence: GoalConfidence,
		sections: z.array(z.object({ section: z.string(), total: z.number().int(), decided: z.number().int(), open: z.number().int(), limits: z.number().int() })),
		/** Rows the agent decided on its own (state `assumed`). */
		assumed: z.array(GoalDecision),
		/** Rows still open. */
		openRows: z.array(GoalDecision),
		/** The limits. */
		limitRows: z.array(GoalDecision),
	})
	.meta({ id: "GoalDecisions" });
export type GoalDecisions = z.infer<typeof GoalDecisions>;

/** Something the goal waits for the person on. */
export const GoalWaiting = z
	.object({
		kind: z.enum(["question", "secret", "apps", "design", "stage", "merge"]),
		title: z.string(),
		detail: z.string(),
		/** For `secret`: the app (`<repo>/<name>`) and the variable. */
		app: z.string().optional(),
		name: z.string().optional(),
	})
	.meta({ id: "GoalWaiting" });
export type GoalWaiting = z.infer<typeof GoalWaiting>;

/** Agent time and cost over the goal's chat and every stage project's chats. */
export const GoalUsage = z.object({ agentMs: z.number(), costUsd: z.number(), turns: z.number().int() }).meta({ id: "GoalUsage" });
export type GoalUsage = z.infer<typeof GoalUsage>;

/** The last check the running (or last) stage's agent ran (`yard check`). */
export const GoalCheck = z.object({ branch: z.string().nullable(), command: z.string(), ok: z.boolean(), at: z.string() }).meta({ id: "GoalCheck" });

export const Goal = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		slug: z.string(),
		title: z.string(),
		statement: z.string(),
		autonomy: GoalAutonomy,
		alwaysAsk: z.array(GoalAlwaysAsk),
		phase: GoalPhase,
		state: GoalState,
		pausedAt: z.string().nullable(),
		pausedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		chatId: z.string().nullable(),
		docId: z.string().nullable(),
		/** The pinned repositories it builds in. Empty: none yet (the agent asks once the stack is decided). */
		repos: z.array(z.object({ repoId: z.string(), slug: z.string(), branch: z.string().nullable() })),
		health: GoalHealth.nullable(),
		healthText: z.string().nullable(),
		healthAt: z.string().nullable(),
		designRound: z.number().int(),
		designKeptAt: z.string().nullable(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
		closedAt: z.string().nullable(),
		stages: z.array(GoalStage),
		/** The changes from the last two weeks, newest first. */
		changes: z.array(GoalChange),
		usage: GoalUsage,
		/** Criteria of every planned stage, and how many their projects ticked. */
		criteria: z.object({ met: z.number().int(), total: z.number().int() }),
		/** The question the agent waits on, in its words; null when none. */
		openQuestion: z.string().nullable(),
		/** Something waits for the person (a question, an app change, a secret). */
		needsYou: z.boolean(),
		/** App changes proposed in the goal's chats that wait for the person. */
		appChanges: z.number().int(),
		/** Read from goal.md; null when it cannot be read (the runner is away) or in a list. */
		decisions: GoalDecisions.nullable(),
		waiting: z.array(GoalWaiting),
		lastCheck: GoalCheck.nullable(),
		/** The last iteration (running or not); null before the first. */
		iteration: z.union([GoalIteration, z.null()]),
		/** The last 20 iterations, newest first; empty in a list. */
		iterations: z.array(GoalIteration),
		/** What keeps it from its next iteration (see `GoalWaitingFor`). */
		waitingFor: GoalWaitingFor.nullable(),
		/** Iterations in a row that changed nothing. */
		stalls: z.number().int(),
		/** The stage whose project is done and waits for Merge; null when none. */
		readyToMerge: z.number().int().nullable(),
	})
	.meta({ id: "Goal" });
export type Goal = z.infer<typeof Goal>;

export const GoalList = z.object({ goals: z.array(Goal) }).meta({ id: "GoalList" });

export const CreateGoalBody = z
	.object({
		statement: z.string().trim().min(1).max(20_000),
		title: z.string().trim().min(1).max(80).optional(),
		autonomy: GoalAutonomy.default("ask"),
		alwaysAsk: z.array(GoalAlwaysAsk).max(20).default(DEFAULT_ALWAYS_ASK),
		/** The pinned repositories the goal builds in, each at a branch (left out: the one the workspace reads it at). */
		repos: z
			.array(
				z.object({
					repoId: z.string().max(40),
					branch: z
						.string()
						.trim()
						.max(200)
						.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
						.optional(),
				}),
			)
			.max(10)
			.optional(),
		/** False: no goal block is put on the workspace's Main canvas (the caller places one on another canvas). */
		placeBlock: z.boolean().optional(),
		/** Context, as a chat message takes it. */
		blocks: z.array(BlockRef).max(50).optional(),
		contextDocs: z.array(ChatContextDoc).max(20).optional(),
		contextCanvases: z.array(ChatContextCanvas).max(10).optional(),
		attachments: z.array(z.string().max(1100)).max(100).optional(),
		excludedPins: z.array(z.string().max(200)).max(200).optional(),
		/** Things and files given as context, as a chat message takes them (`SendChatBody.context`). */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "CreateGoalBody" });
export type CreateGoalBody = z.infer<typeof CreateGoalBody>;

export const UpdateGoalBody = z
	.object({ title: z.string().trim().min(1).max(80).optional(), autonomy: GoalAutonomy.optional(), alwaysAsk: z.array(GoalAlwaysAsk).max(20).optional() })
	.meta({ id: "UpdateGoalBody" });

export const GoalStageFeedbackBody = z.object({ text: z.string().trim().min(1).max(20_000) }).meta({ id: "GoalStageFeedbackBody" });

/** A stage's plan as the agent writes it (`yard goal plan <file>`). */
export const GoalPlan = z
	.object({
		stages: z
			.array(
				z.object({
					title: z.string().trim().min(1).max(120),
					criteria: z.array(z.union([z.string().trim().min(1).max(500), GoalCriterion])).max(60),
				}),
			)
			.min(1)
			.max(30),
		/** One line on why, shown on the change. */
		summary: z.string().trim().max(300).optional(),
	})
	.meta({ id: "GoalPlan" });
export type GoalPlan = z.infer<typeof GoalPlan>;

/** A line of a proposed app change: a field of the app (`start`, `port`, `uses`, `env`, …) that comes (`+`) or goes (`-`). */
export const GoalAppDiffLine = z.object({ op: z.enum(["+", "-"]), key: z.string(), text: z.string() }).meta({ id: "GoalAppDiffLine" });
export type GoalAppDiffLine = z.infer<typeof GoalAppDiffLine>;

/**
 * An app change one of the goal's agents proposed (an `app` chat action nobody saved or skipped yet), as a diff
 * against the config that applies now. `containerId`/`stage`: it came from a stage project's chat. `secrets`: the
 * names it declares, never a value.
 */
export const GoalAppProposal = z
	.object({
		chatId: z.string(),
		messageId: z.string(),
		index: z.number().int(),
		containerId: z.string().nullable(),
		stage: z.number().int().nullable(),
		repo: z.string(),
		name: z.string(),
		kind: z.enum(["add", "change"]),
		why: z.string().nullable(),
		lines: z.array(GoalAppDiffLine),
		/** The proposed app, to save as it is (Apply). */
		spec: AppSpec,
		secrets: z.array(z.string()),
	})
	.meta({ id: "GoalAppProposal" });
export type GoalAppProposal = z.infer<typeof GoalAppProposal>;

/** The goal's Apps tab: the apps of its repositories as the workspace runs them, the changes waiting, and the secrets without a value. */
export const GoalApps = z
	.object({
		repos: z.array(z.string()),
		apps: z.array(ResolvedApp),
		/** The runner the apps run on. */
		runsOn: z.object({ name: z.string(), domain: z.string().nullable(), online: z.boolean() }).nullable(),
		proposals: z.array(GoalAppProposal),
		/** Env variables of those apps (and secrets of the proposals) that need a value: `app` is `<repo>/<name>`. */
		secretsNeeded: z.array(z.object({ app: z.string(), name: z.string() })),
	})
	.meta({ id: "GoalApps" });
export type GoalApps = z.infer<typeof GoalApps>;

/** `decided`/`total`, against `Low`/`Fair`/`Good`/`High`. */
export function goalConfidence(readiness: number): GoalConfidence {
	if (readiness < 0.5) return "Low";
	if (readiness < 0.75) return "Fair";
	if (readiness < 0.9) return "Good";
	return "High";
}
