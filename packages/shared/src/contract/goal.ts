import { z } from "zod";
import { CONTEXT_LIMIT, ContextEntity, ContextPath } from "./context.ts";
import { AgentChoice, BlockRef, ChatContextCanvas, ChatContextDoc } from "./agent.ts";
import { AppSpec, ResolvedApp } from "./apps.ts";

/**
 * A goal: one sentence ("Build my own Discord") that an agent carries to the end. It interviews the person into a
 * decision document (goal.md, a doc of the workspace), and works through a list of ordinary projects shown on a board.
 * The goal's chat (`chatId`) is its agent: notes written there change what comes next.
 */

/** `ask`: every open decision waits for the person. `autopilot`: the agent decides and writes it down as assumed. */
export const GoalAutonomy = z.enum(["ask", "autopilot"]);
export type GoalAutonomy = z.infer<typeof GoalAutonomy>;

/** What an iteration recorded of where the goal was. */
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

/** Offered under "Always asks", not on by default: with it, a finished project waits for the person's Merge, also on autopilot. */
export const MERGE_ALWAYS_ASK: GoalAlwaysAsk = { kind: "merge", label: "Merging a project into the base branch" };

/**
 * A workspace's "Ask before" (workspace settings → Agents): what agents stop and ask about on every project, in the
 * same words as a goal's "Always asks". A goal's own list adds to it. With `merge` on it, a finished project waits for
 * a person's Merge: nothing merges it by itself, a goal's autopilot included.
 */
export const DEFAULT_ASK_BEFORE: GoalAlwaysAsk[] = [
	{ kind: "delete-data", label: "Deleting data" },
	{ kind: "secrets", label: "New secrets" },
	{ kind: "merge", label: "Merging to main" },
];

/** The workspace's and a goal's lists together, each kind or custom label once, the workspace's first. */
export function joinAsks(workspace: readonly GoalAlwaysAsk[], goal: readonly GoalAlwaysAsk[] = []): GoalAlwaysAsk[] {
	const out: GoalAlwaysAsk[] = [];
	for (const item of [...workspace, ...goal]) {
		const same = out.some((one) => (item.kind === "custom" ? one.kind === "custom" && one.label.toLowerCase() === item.label.toLowerCase() : one.kind === item.kind));
		if (!same) out.push(item);
	}
	return out;
}

/**
 * Why the driver wakes a goal, or why an iteration of it started: its first turn, the driver carrying it on
 * (`continue`), the person answering or writing a note, a project finished or stuck, app changes settled, a resume,
 * the last check before the goal is met (`verify`), or Try again (`retry`).
 */
export const GOAL_WAKE_REASONS = ["first", "continue", "answered", "note", "project-finished", "project-stuck", "apps-applied", "resumed", "verify", "retry"] as const;
export const GoalWakeReason = z.enum(GOAL_WAKE_REASONS);
export type GoalWakeReason = z.infer<typeof GoalWakeReason>;

/** @deprecated What iterations from before the goal backfill may say. The driver never writes these. */
export const LEGACY_GOAL_WAKE_REASONS = ["design-kept", "design-timeout", "stage-start", "stage-finished", "stage-merged", "stage-stuck"] as const;
/** What an iteration's row may hold: today's reasons and those of iterations kept from before. */
export const GOAL_ITERATION_REASONS = [...GOAL_WAKE_REASONS, ...LEGACY_GOAL_WAKE_REASONS] as const;

/** How an iteration ended: it moved the goal on, it waits for the person, it changed nothing, or its turn failed. */
export const GoalIterationOutcome = z.enum(["progress", "waiting", "no-change", "error"]);
export type GoalIterationOutcome = z.infer<typeof GoalIterationOutcome>;

/** One step the goal was taken on: what woke it, what the turn did, and how it ended. `running`: not ended yet. */
export const GoalIteration = z
	.object({
		id: z.string(),
		index: z.number().int(),
		reason: z.enum(GOAL_ITERATION_REASONS),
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
 * What keeps the goal from its next iteration: a question, app changes, a project to merge, a project's question, a
 * pause, the spend always-asked about, cards only a person can move (`review`: plans, a project without an account, or
 * the review cap reached), three iterations that changed nothing (`stuck`), or nothing left (`met`). Null: it is working,
 * or about to. `design` is deprecated and never set.
 */
export const GoalWaitingFor = z.enum(["question", "apps", "design", "merge", "stage-question", "paused", "always-ask", "review", "stuck", "met"]);
export type GoalWaitingFor = z.infer<typeof GoalWaitingFor>;

/** A criterion of a stage. `addedAt` and `note`: it came in later, from a note in the chat ("Added from your note at 13:12"). */
export const GoalCriterion = z
	.object({ text: z.string().trim().min(1).max(500), addedAt: z.string().nullable().optional(), note: z.string().max(200).nullable().optional() })
	.meta({ id: "GoalCriterion" });
export type GoalCriterion = z.infer<typeof GoalCriterion>;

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

/** Agent time and cost over the goal's chat and every project's chats. */
export const GoalUsage = z.object({ agentMs: z.number(), costUsd: z.number(), turns: z.number().int() }).meta({ id: "GoalUsage" });
export type GoalUsage = z.infer<typeof GoalUsage>;

/** The last check one of the goal's project agents ran (`yard check`). */
export const GoalCheck = z.object({ branch: z.string().nullable(), command: z.string(), ok: z.boolean(), at: z.string() }).meta({ id: "GoalCheck" });

/** A thing given to a goal, and how it is kept: re-read while it changes (`live`), once (`copy`), only named (`link`), or as at a commit. */
export const GoalContextItem = z
	.object({ ref: ContextEntity, keptAs: z.enum(["live", "copy", "link", "commit"]) })
	.meta({ id: "GoalContextItem" });
export type GoalContextItem = z.infer<typeof GoalContextItem>;

export const Goal = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		slug: z.string(),
		title: z.string(),
		statement: z.string(),
		autonomy: GoalAutonomy,
		alwaysAsk: z.array(GoalAlwaysAsk),
		state: GoalState,
		pausedAt: z.string().nullable(),
		pausedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** Why it is paused: a person paused it, or its spend reached its budget. Null while it is not paused. */
		pausedReason: z.enum(["person", "budget"]).nullable(),
		/** What its agents may spend in all, in US cents (compared with `usage.costUsd`); null: no limit. */
		budgetCents: z.number().int().nullable(),
		chatId: z.string().nullable(),
		docId: z.string().nullable(),
		/** The repositories it builds in. Empty: none yet (the agent asks once the stack is decided). */
		repos: z.array(z.object({ repoId: z.string(), slug: z.string(), branch: z.string().nullable() })),
		health: GoalHealth.nullable(),
		healthText: z.string().nullable(),
		healthAt: z.string().nullable(),
		/** New work pauses at this many items to review. */
		reviewCap: z.number().int(),
		/** Projects at work at the same time. */
		concurrency: z.number().int(),
		/** Things given to the goal, each with how it is kept. */
		context: z.array(GoalContextItem),
		/** The doc side of the board is shown. */
		boardDocOn: z.boolean(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
		closedAt: z.string().nullable(),
		/** The changes from the last two weeks, newest first. */
		changes: z.array(GoalChange),
		usage: GoalUsage,
		/** Criteria of its projects, and how many are ticked. */
		criteria: z.object({ met: z.number().int(), total: z.number().int() }),
		/** Its projects: all, at work, for you to review, and done. */
		projects: z.object({ total: z.number().int(), running: z.number().int(), review: z.number().int(), done: z.number().int() }),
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
	})
	.meta({ id: "Goal" });
export type Goal = z.infer<typeof Goal>;

export const GoalList = z
	.object({
		goals: z.array(Goal),
		/** The goal.md of each closed goal: closed goals are not listed, and their docs still stay out of doc lists. */
		closedDocIds: z.array(z.string()),
	})
	.meta({ id: "GoalList" });

export const CreateGoalBody = z
	.object({
		statement: z.string().trim().min(1).max(20_000),
		title: z.string().trim().min(1).max(80).optional(),
		autonomy: GoalAutonomy.default("ask"),
		alwaysAsk: z.array(GoalAlwaysAsk).max(20).default(DEFAULT_ALWAYS_ASK),
		/** The repositories the goal builds in, each at a branch (left out: the one the workspace reads it at). */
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
		/** Things and files given as context, as a chat message takes them (`SendChatBody.context`). */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "CreateGoalBody" });
export type CreateGoalBody = z.infer<typeof CreateGoalBody>;

export const UpdateGoalBody = z
	.object({
		title: z.string().trim().min(1).max(80).optional(),
		autonomy: GoalAutonomy.optional(),
		alwaysAsk: z.array(GoalAlwaysAsk).max(20).optional(),
		reviewCap: z.number().int().min(1).max(100).optional(),
		concurrency: z.number().int().min(1).max(20).optional(),
		context: z.array(GoalContextItem).max(100).optional(),
		boardDocOn: z.boolean().optional(),
		/** The repositories it builds in, each with its base branch (made when a project first needs it). Replaces the list. */
		repos: z
			.array(
				z.object({
					repoId: z.string().max(40),
					branch: z
						.string()
						.trim()
						.max(200)
						.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
						.nullable(),
				}),
			)
			.max(10)
			.optional(),
	})
	.meta({ id: "UpdateGoalBody" });

/**
 * Sets, raises or clears a goal's budget (`null`: no limit). A budget at or below what it spent already is refused with
 * 409 `goal_budget_below_spend`; a goal paused by its budget goes on once the new one is above its spend.
 */
export const GoalBudgetBody = z
	.object({ budgetCents: z.number().int().min(100).max(100_000_000).nullable() })
	.meta({ id: "GoalBudgetBody" });

/** @deprecated The route refuses with 410 `goal_stages_removed`. */
export const GoalStageFeedbackBody = z.object({ text: z.string().trim().min(1).max(20_000) }).meta({ id: "GoalStageFeedbackBody" });

/** @deprecated The old plan of stages: what `goal_change` rows made before the backfill hold. */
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
 * against the config that applies now. `containerId`: it came from a project's chat. `stage` is deprecated and always
 * null. `secrets`: the names it declares, never a value.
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

/** The columns of a goal's board. */
export const GoalBoardColumn = z.enum(["forYou", "nextUp", "working", "done"]);
export type GoalBoardColumn = z.infer<typeof GoalBoardColumn>;

/** A project on the board. `research`: it has no repository. `reason`: why it is for you to review. */
export const GoalProjectCard = z
	.object({
		kind: z.literal("project"),
		id: z.string(),
		slug: z.string(),
		title: z.string(),
		status: z.enum(["creating", "draft", "ready", "done"]),
		agentState: z.enum(["idle", "running", "awaiting_input", "error", "background"]),
		position: z.number().int().nullable(),
		research: z.boolean(),
		reason: z.enum(["plan", "ready", "no_account"]).nullable(),
		/** It could not start and is not tried again until someone acts on the card. */
		blocked: z.literal("no_account").nullable(),
		blockedReason: z.string().nullable(),
		deferred: z.boolean(),
		approvedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** Null until screenshots are stored where the API can read them cheaply. */
		latestScreenshot: z.string().nullable(),
		criteria: z.object({ done: z.number().int(), total: z.number().int() }),
	})
	.meta({ id: "GoalProjectCard" });
export type GoalProjectCard = z.infer<typeof GoalProjectCard>;

/** An open row of goal.md. */
export const GoalDecisionCard = z
	.object({ kind: z.literal("decision"), id: z.string(), section: z.string(), key: z.string(), value: z.string(), why: z.string() })
	.meta({ id: "GoalDecisionCard" });

/** An edit an agent of the goal's chat proposed to a doc. */
export const GoalDocEditCard = z
	.object({ kind: z.literal("doc_edit"), id: z.string(), docId: z.string(), chatId: z.string(), before: z.string(), after: z.string(), createdAt: z.string() })
	.meta({ id: "GoalDocEditCard" });

/** A proposed app change; settled by `chatId`, `messageId` and `index`, as on the Apps tab. */
export const GoalAppCard = z
	.object({ kind: z.literal("app"), id: z.string(), chatId: z.string(), messageId: z.string(), index: z.number().int(), containerId: z.string().nullable(), repo: z.string(), name: z.string(), change: z.enum(["add", "change"]), why: z.string().nullable(), lines: z.array(GoalAppDiffLine), secrets: z.array(z.string()) })
	.meta({ id: "GoalAppCard" });

export const GoalBoardCard = z.discriminatedUnion("kind", [GoalProjectCard, GoalDecisionCard, GoalDocEditCard, GoalAppCard]).meta({ id: "GoalBoardCard" });
export type GoalBoardCard = z.infer<typeof GoalBoardCard>;

/** The goal's board. `reviewCount`: projects ready to merge, plans to approve and open decisions, against `reviewCap`. `running`: projects at work, against `concurrency`. */
export const GoalBoard = z
	.object({
		goalId: z.string(),
		columns: z.object({ forYou: z.array(GoalBoardCard), nextUp: z.array(GoalBoardCard), working: z.array(GoalBoardCard), done: z.array(GoalBoardCard) }),
		reviewCap: z.number().int(),
		reviewCount: z.number().int(),
		concurrency: z.number().int(),
		running: z.number().int(),
	})
	.meta({ id: "GoalBoard" });
export type GoalBoard = z.infer<typeof GoalBoard>;

/** Moves a card: within its column, or to another with the same result as that column's button. */
export const MoveGoalProjectBody = z.object({ column: GoalBoardColumn.optional(), position: z.number().int().min(0).max(10_000) }).meta({ id: "MoveGoalProjectBody" });

/** `decided`/`total`, against `Low`/`Fair`/`Good`/`High`. */
export function goalConfidence(readiness: number): GoalConfidence {
	if (readiness < 0.5) return "Low";
	if (readiness < 0.75) return "Fair";
	if (readiness < 0.9) return "Good";
	return "High";
}
