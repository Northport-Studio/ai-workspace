/** Projects (`container` rows): their worktrees, criteria, attachments, links, merge queue and the bodies that change them. */
import { z } from "zod";
import { PROGRESS_STATES, type ProjectProgress as ParsedProgress } from "../progress.ts";
import { AgentProvider, AgentTodo } from "./agent-events.ts";
import { TestRun } from "./test-runs.ts";
import { TestFailure } from "./tests.ts";
import { CheckoutMode, VerificationDepth } from "./workspace.ts";
import { CONTEXT_LIMIT, ContextEntity, ContextManifestEntry, ContextPath } from "./context.ts";
import { AgentChoice } from "./agent-accounts.ts";
import { BlockRef, ChatBackgroundProcess } from "./chat-messages.ts";

/** `VerificationDepth` where it may be null: a named schema would lose its null in the generated client. */
const ProjectVerificationDepth = z.enum(VerificationDepth.options).nullable();

// ---- containers ----------------------------------------------------------------------

export const ContainerStatus = z.enum(["creating", "draft", "ready", "done"]);
export type ContainerStatus = z.infer<typeof ContainerStatus>;
/** `background`: no turn runs, but work the agent started is still running in the project's box. */
export const AgentState = z.enum(["idle", "running", "awaiting_input", "error", "background"]);
export type AgentState = z.infer<typeof AgentState>;
/** How a project starts: with a spec to review first, or straight to work. */
export const ContainerFlow = z.enum(["spec", "direct"]);
export type ContainerFlow = z.infer<typeof ContainerFlow>;

/** Whether GitHub can merge a pull request into its base: `unknown` while GitHub is still working it out. */
export const PrMergeable = z.enum(["mergeable", "conflicting", "unknown"]);
export type PrMergeable = z.infer<typeof PrMergeable>;
/** A git operation left half done in a checkout. */
export const GitOperationDto = z.enum(["merge", "rebase", "cherry_pick", "revert"]);

export const ContainerPr = z.object({
	number: z.number().int(),
	url: z.string(),
	state: z.enum(["open", "closed", "merged"]),
	mergeable: PrMergeable,
	/** A draft on GitHub: opened while spec criteria were open, marked ready for review once they are ticked or accepted. */
	draft: z.boolean(),
});

/**
 * A checkout of a workspace repository inside a project's directory that is not one of the project's worktrees: made
 * with `git worktree add` rather than `yard worktree add`, beside the project's own checkout of that repository or
 * deeper in the directory. Its commits are not pushed and its changes are not in the Changes tab until it is dealt with.
 */
export const UnmanagedWorktree = z
	.object({
		/** The repository's directory name under `repos/`. */
		repo: z.string(),
		/** Where it is, relative to the project's directory (`wt-load-fix`, `atlas/wt-fix`). */
		path: z.string(),
		/** The branch it is on; null when detached. */
		branch: z.string().nullable(),
	})
	.meta({ id: "UnmanagedWorktree" });
export type UnmanagedWorktree = z.infer<typeof UnmanagedWorktree>;

export const ContainerRepo = z
	.object({
		/** This worktree, among a project's: it can hold a repository twice with a follow-up. */
		linkId: z.string(),
		/** The repository's own directory name; `slug` is this checkout's (a follow-up's differs). */
		repoSlug: z.string(),
		deployOrder: z.number().int().nullable(),
		followsId: z.string().nullable(),
		part: z.number().int().nullable(),
		autoRebase: z.boolean(),
		repoId: z.string(),
		slug: z.string(),
		fullName: z.string(),
		/** `direct`: the repository's own checkout in `repos/<repo>` (no worktree), held by this project while it is open. */
		mode: z.enum(["worktree", "readonly", "direct"]),
		/** Direct only: `workspace` works on the workspace branch (nothing is pushed by itself), `new` on the project's branch made in the same checkout. */
		directBranch: z.enum(["new", "workspace"]).nullable().optional(),
		/** `<slug>` for worktrees (`ctr/<slug>` for projects made before). */
		branch: z.string(),
		base: z.string(),
		additions: z.number().int(),
		deletions: z.number().int(),
		commits: z.number().int(),
		/** Uncommitted files. */
		dirty: z.number().int(),
		pushed: z.boolean(),
		unpushed: z.number().int(),
		/** Commits on the branch that its base (`origin/<base>`, as last fetched) does not have, and the other way round. */
		aheadBase: z.number().int(),
		behindBase: z.number().int(),
		/** Commits on the branch's own upstream that are not here yet: Pull brings them. */
		upstreamBehind: z.number().int(),
		/** A merge or rebase left half done in the worktree, and the files that still conflict. */
		operation: GitOperationDto.nullable(),
		conflicted: z.array(z.string()),
		/** The checkout was deleted when the container was done; it comes back when the container is started again. */
		worktreeRemoved: z.boolean(),
		/** Its checkout has been measured on the runner: there is something for git to read. */
		checkedOut: z.boolean().optional(),
		pr: ContainerPr.nullable(),
	})
	.meta({ id: "ContainerRepo" });
export type ContainerRepo = z.infer<typeof ContainerRepo>;

/** What the agent is doing right now, for the pages that show a project without its chat. Null while no agent runs. */
export const ContainerActivity = z.object({ text: z.string(), steps: z.array(z.string()), writingSpec: z.boolean() }).meta({ id: "ContainerActivity" });

/**
 * What the failed step of a project's setup left behind, as the runner reported it (redacted there): for a git
 * command, the command, where it ran, how it ended and git's own last lines. Shown under the setup error's Details.
 */
export const SetupFailureDetail = z
	.object({
		/** The runner's step ("worktree", "history repo", "dependencies") and the repository it was for. */
		step: z.string().optional(),
		repo: z.string().optional(),
		args: z.array(z.string()).optional(),
		cwd: z.string().optional(),
		code: z.number().int().nullable().optional(),
		timedOut: z.boolean().optional(),
		durationMs: z.number().optional(),
		output: z.string().optional(),
		git: z.string().nullable().optional(),
		gitLfs: z.string().optional(),
		path: z.string().optional(),
		home: z.string().optional(),
	})
	.meta({ id: "SetupFailureDetail" });
export type SetupFailureDetail = z.infer<typeof SetupFailureDetail>;
export type ContainerActivity = z.infer<typeof ContainerActivity>;

/** The agent's progress file (`.yard/progress.md`) as the runner parsed it: steps grouped by phase, each with its state. */
export const ProjectProgress = z
	.object({
		state: z.enum(PROGRESS_STATES).nullable(),
		/** 1-based. */
		currentPhase: z.number().int().nullable(),
		updated: z.string().nullable(),
		lastAction: z.string().nullable(),
		/** What the agent suggests a person does next (`next_step`), offered as the header's main button when no git step is due. Left out by runners from before it. */
		nextStep: z.string().nullable().optional(),
		phases: z.array(
			z.object({
				/** Null for the steps of a file without phases. */
				title: z.string().nullable(),
				steps: z.array(z.object({ n: z.number().int().nullable(), text: z.string(), status: z.enum(["pending", "in_progress", "done", "blocked"]), note: z.string().nullable(), commit: z.string().nullable() })),
			}),
		),
	})
	.meta({ id: "ProjectProgress" });
export type ProjectProgress = z.infer<typeof ProjectProgress>;
// The schema and the parser's result are the same shape.
true satisfies (ParsedProgress extends ProjectProgress ? (ProjectProgress extends ParsedProgress ? true : false) : false);

/**
 * A criterion that fails only because of failures its base branch has too (`yard tests compare --for`): the first
 * ten, how many there are, and the base commit they were seen at. `conflict`: a re-check after the base moved could
 * not merge the project's branch onto it.
 */
export const CriterionBlock = z
	.object({
		repo: z.string(),
		/** The base branch the failures are on, e.g. `main`. */
		branch: z.string(),
		baseSha: z.string(),
		failures: z.array(TestFailure),
		count: z.number().int(),
		conflict: z.boolean(),
		checkedAt: z.string(),
	})
	.meta({ id: "CriterionBlock" });
export type CriterionBlock = z.infer<typeof CriterionBlock>;

/** An acceptance criterion of the spec that is not ticked, with the reason the agent gave (`Open: …` under it). */
/** How much a criterion matters (`(must)`, `(should)`, `(nice)` in spec.md): only open must-haves hold up the merge. */
export const CriterionPriority = z.enum(["must", "should", "nice"]).meta({ id: "CriterionPriority" });

/**
 * An acceptance criterion of the spec that is not ticked, with the reason the agent gave (`Open: …` under it), its
 * priority, its area (the `###` heading it sits under) and its `#tags`.
 */
export const OpenCriterion = z
	.object({
		text: z.string(),
		reason: z.string().nullable(),
		blocked: CriterionBlock.nullable().default(null),
		priority: CriterionPriority.default("must"),
		area: z.string().nullable().default(null),
		tags: z.array(z.string()).default([]),
	})
	.meta({ id: "OpenCriterion" });
export type OpenCriterion = z.input<typeof OpenCriterion>;

const PriorityCount = z.object({ done: z.number().int(), total: z.number().int(), skipped: z.number().int() });

/**
 * A spec's criteria counted by priority, by area (in the spec's order; `name` null for those outside any `###` area)
 * and by tag. `marked`: some criterion has a priority mark; without one, every criterion is a must-have.
 */
export const CriteriaBreakdown = z
	.object({
		marked: z.boolean(),
		priorities: z.object({ must: PriorityCount, should: PriorityCount, nice: PriorityCount }),
		areas: z.array(z.object({ name: z.string().nullable(), done: z.number().int(), total: z.number().int(), skipped: z.number().int(), mustOpen: z.number().int() })),
		tags: z.array(z.object({ tag: z.string(), open: z.number().int(), total: z.number().int() })),
	})
	.meta({ id: "CriteriaBreakdown" });
export type CriteriaBreakdown = z.infer<typeof CriteriaBreakdown>;

/** The HEAD of each of a project's worktrees when something was verified: `{ "<repo slug>": "<sha>" }`. */
export const CommitShas = z.record(z.string(), z.string()).meta({ id: "CommitShas" });

/** A criterion ticked through `yard criteria tick`, kept on the API with the commits it was verified on. */
export const CriterionTick = z.object({ text: z.string(), tickedAt: z.string(), commits: CommitShas }).meta({ id: "CriterionTick" });
export type CriterionTick = z.infer<typeof CriterionTick>;

/**
 * An acceptance criterion someone skipped (on the project's Plan tab): the agent no longer works on it, it counts as
 * skipped rather than met, and it no longer holds up merging. `reason` is what they wrote, if anything.
 */
export const SkippedCriterion = z
	.object({ text: z.string(), reason: z.string().nullable(), by: z.object({ id: z.string(), name: z.string() }).nullable(), at: z.string() })
	.meta({ id: "SkippedCriterion" });
export type SkippedCriterion = z.infer<typeof SkippedCriterion>;
export const SkipCriterionBody = z.object({ text: z.string().min(1).max(2000), reason: z.string().max(500).optional() }).meta({ id: "SkipCriterionBody" });
export const RestoreCriterionBody = z.object({ text: z.string().min(1).max(2000) }).meta({ id: "RestoreCriterionBody" });

/** The last check the agent ran with `yard check`: the command, how it ended, and on which commits. */
export const CheckResult = z.object({ command: z.string(), ok: z.boolean(), exitCode: z.number().int(), at: z.string(), commits: CommitShas }).meta({ id: "CheckResult" });
export type CheckResult = z.infer<typeof CheckResult>;

/**
 * Where a project is in its workspace's merge queue. `queued`: waiting its turn. `preparing`: pushing, opening pull
 * requests, merging the base in. `resolving`: the agent fixes conflicts. `waiting`: GitHub is still working out
 * whether it can merge. `checks`: waiting for CI (only with the workspace's setting on). `merging`, then `merged`.
 * `failed` stays in the list (Retry, Remove); `removed` was taken out.
 */
export const MergeQueueState = z.enum(["queued", "preparing", "resolving", "waiting", "checks", "merging", "merged", "failed", "removed"]).meta({ id: "MergeQueueState" });
export type MergeQueueState = z.infer<typeof MergeQueueState>;
export const MergeMethod = z.enum(["merge", "squash", "rebase"]).meta({ id: "MergeMethod" });

/** A project's own CPU, memory and `/dev/shm` for its box. Null: the workspace's. */
export const ContainerLimits = z
	.object({ cpus: z.number().min(0.25).max(256).nullable(), memoryMb: z.number().int().min(256).max(4_194_304).nullable(), shmMb: z.number().int().min(64).max(16_384).nullable() })
	.meta({ id: "ContainerLimits" });
export type ContainerLimits = z.infer<typeof ContainerLimits>;

/** A follow-up of a project's report that is an entry of the workspace's feedback. */
export const ContainerFollowUpEntry = z.object({ title: z.string(), entryId: z.string() }).meta({ id: "ContainerFollowUpEntry" });
export type ContainerFollowUpEntry = z.infer<typeof ContainerFollowUpEntry>;

/** A project's report: what the agent wrote in `.yard/report.md` when the work was done, as Markdown. Kept after the project is closed. */
export const ContainerReport = z
	.object({
		/** Markdown. Pictures and files are named by their path in the project's directory (`uploads/card.png`). */
		text: z.string(),
		updatedAt: z.string(),
		/** The workspace's feedback entries its follow-ups became (when it was closed, or with "Add to Feedback"), by follow-up title. */
		followUps: z.array(ContainerFollowUpEntry),
	})
	.meta({ id: "ContainerReport" });
export type ContainerReport = z.infer<typeof ContainerReport>;

/** What `POST /v1/containers/{id}/follow-ups/feedback` answers: the entries of the project's follow-ups in the workspace's feedback. */
export const ContainerFollowUpEntries = z.object({ entries: z.array(ContainerFollowUpEntry) }).meta({ id: "ContainerFollowUpEntries" });
export type ContainerFollowUpEntries = z.infer<typeof ContainerFollowUpEntries>;

/** A file attached to a project after it was made: listed under Context on the project page ("Attached by Alex, 1 hour ago"). */
export const AttachmentKeptAs = z.enum(["live", "copy", "link", "commit"]).meta({ id: "AttachmentKeptAs" });
export type AttachmentKeptAs = z.infer<typeof AttachmentKeptAs>;
export const ContainerAttachment = z
	.object({
		id: z.string(),
		name: z.string(),
		/** Bytes, as the runner measured the file. */
		size: z.number().int(),
		/** Null when the person's account is gone. */
		attachedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		attachedAt: z.string(),
		/** Where the file is, under the project's directory (`.yard/attachments/…`). */
		path: z.string(),
		/** Live: copied again at turn start when its origin changed and the copy has no edits. Copy: once. Link: only named. Commit: as at `pinnedRef`. */
		keptAs: AttachmentKeptAs,
		pinnedRef: z.string().nullable(),
		/** Where it came from, under the workspace's home; null for a file uploaded straight to the project. */
		originPath: z.string().nullable(),
		originVersion: z.string().nullable(),
		addedBecause: z.string().nullable(),
	})
	.meta({ id: "ContainerAttachment" });
export type ContainerAttachment = z.infer<typeof ContainerAttachment>;
export const ContainerAttachments = z.object({ attachments: z.array(ContainerAttachment) }).meta({ id: "ContainerAttachments" });

/** A path under the workspace's home; the runner's jail refuses anything that walks out of it. */
const OriginPath = z.string().min(1).max(1000).regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\\\0]+$/);
/** Attaches a file of the workspace as it is kept: a copy of it in the project, or (`link`) only its name. */
export const AttachOriginBody = z
	.object({
		origin: OriginPath,
		name: z.string().trim().min(1).max(200).optional(),
		keptAs: AttachmentKeptAs.default("copy"),
		/** For `commit`: the commit to keep it at, read from `repo`. `origin` is then the path in that repository. */
		pinnedRef: z.string().regex(/^[0-9a-f]{7,64}$/).optional(),
		repo: z.string().max(200).optional(),
		addedBecause: z.string().trim().max(300).optional(),
	})
	.meta({ id: "AttachOriginBody" });
export type AttachOriginBody = z.infer<typeof AttachOriginBody>;
/** Starts a follow-up of a worktree: a new branch on top of `link`'s. */
export const CreateFollowUpBody = z.object({ linkId: z.string().max(64) }).meta({ id: "CreateFollowUpBody" });
/** How many sub-projects one `POST /v1/containers/{id}/children` creates at most. */
export const SUB_PROJECTS_PER_CALL = 50;
/**
 * Sub-projects of a project, made in one call: each set up but not started (no agent turn runs until someone opens
 * it), with its instructions as its spec draft and the parent's repositories, linked blocks and agent choice.
 * `base: "parent"` (the default) starts each worktree from the parent's branch where the parent has an unmerged one;
 * `"main"` from the workspace's branch, as a top-level project does.
 */
export const CreateSubProjectsBody = z
	.object({
		items: z
			.array(z.object({ title: z.string().trim().min(1).max(80), instructions: z.string().trim().max(20_000).default("") }))
			.min(1)
			.max(SUB_PROJECTS_PER_CALL),
		base: z.enum(["parent", "main"]).default("parent"),
	})
	.meta({ id: "CreateSubProjectsBody" });

/** What a project is linked to: a doc, prototype, file, other project or piece of research of the workspace. */
export const ProjectLinkKind = z.enum(["doc", "prototype", "file", "project", "research"]);
export type ProjectLinkKind = z.infer<typeof ProjectLinkKind>;
export const ProjectLink = z
	.object({
		kind: ProjectLinkKind,
		/** The item's id: a doc id, a prototype's block id, a file path, a project's id, a research tab's id. */
		id: z.string().trim().min(1).max(500),
		/** What it was called when linked, for when the item is not at hand. */
		label: z.string().trim().max(200).optional(),
	})
	.meta({ id: "ProjectLink" });
export type ProjectLink = z.infer<typeof ProjectLink>;

/**
 * The workspace's reviewer ("Who reviews") reading a project's diff after a turn of its agent changed it: `reviewing`
 * while its turn runs, `done` with the line comments it left, `failed` with why. It never holds the project up.
 */
export const ProjectReview = z
	.object({
		state: z.enum(["reviewing", "done", "failed"]),
		/** The reviewer as the workspace names it ("Codex"). */
		agent: z.string(),
		agentId: z.string(),
		/** Its chat, a child of the project's chat where its reply can be read. */
		chatId: z.string().nullable(),
		/** Line comments it left. */
		comments: z.number().int(),
		/** Its one-line summary, once done. */
		summary: z.string().nullable(),
		error: z.string().nullable(),
		at: z.string(),
	})
	.meta({ id: "ProjectReview" });
export type ProjectReview = z.infer<typeof ProjectReview>;

export const Container = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		slug: z.string(),
		title: z.string(),
		instructions: z.string(),
		flow: ContainerFlow,
		/** The checkout chosen when it was made; null follows the workspace's. */
		checkoutMode: CheckoutMode.nullable().optional(),
		status: ContainerStatus,
		agentState: AgentState,
		error: z.string().nullable(),
		/** `error` is the agent account's sign-in being refused: it needs signing in again under Account. */
		errorAuth: z.boolean(),
		/** A failed setup's detail (git's command and output) behind `error`; null otherwise. */
		errorDetail: SetupFailureDetail.nullable().optional(),
		activity: ContainerActivity.nullable(),
		/** While the project is set up (`creating`, before its agent's first turn): the step it is at, as a sentence ("Cloning acme/web (42%)", "Creating the worktree for acme/web"). Null or absent otherwise. Live only, never stored. */
		setup: z.string().nullable().optional(),
		/** The agent's plan while working: the whole list, as last reported. */
		plan: z.array(AgentTodo),
		/** Background work still running that the project's chats follow, oldest first. */
		background: z.array(ChatBackgroundProcess),
		/** The project's test runs: those going (oldest first), then the last ones that ended. */
		testRuns: z.array(TestRun),
		/** The agent's progress file, kept across turns. Null when the project has none. */
		progress: ProjectProgress.nullable(),
		/** When the agent's report (`.yard/report.md`) was last written; null without one. Its text: `GET /v1/containers/{id}/report`. */
		reportAt: z.string().nullable(),
		/**
		 * Spec acceptance criteria: ticked / total, the unticked ones (the first 20), and when someone accepted the
		 * project as it is with criteria still open ("Accept as is"; cleared when the criteria change). `ticks`: the
		 * ticks stored on the API (`yard criteria tick`) that still hold, with their commits; `lastCheck`: the last
		 * `yard check` the agent ran. `skipped`: unticked criteria someone skipped one by one; they are not in `open`,
		 * and open criteria are `total - done - skipped.length`.
		 */
		criteria: z.object({
			done: z.number().int(),
			total: z.number().int(),
			open: z.array(OpenCriterion),
			skipped: z.array(SkippedCriterion).default([]),
			/** Counted by priority, area and tag; null for a project not counted since priorities came in. */
			breakdown: CriteriaBreakdown.nullable().default(null),
			acceptedAt: z.string().nullable(),
			ticks: z.array(CriterionTick),
			lastCheck: CheckResult.nullable(),
		}),
		chatId: z.string(),
		/** The container's block on the workspace canvas. */
		blockId: z.string().nullable(),
		/** Ids of the workspace blocks linked into it. */
		links: z.array(z.string()),
		/** The chat-log block on the workspace canvas, once someone exported the conversation there. */
		chatLogBlockId: z.string().nullable(),
		/** The spec block it was made from ("Write spec"), on the tab `sourceSheetId`; null for one made any other way. */
		specBlockId: z.string().nullable().default(null),
		/** The canvas it was made on; null for the workspace's own document. */
		sourceSheetId: z.string().nullable().default(null),
		/** The doc it was started from (the work composer with that doc in its context); null otherwise. */
		sourceDocId: z.string().nullable().default(null),
		/** The docs, prototypes, files, projects and research it was linked to when started, beside `sourceDocId`. */
		linkedItems: z.array(ProjectLink).default([]),
		/** Everything it was given as context and why, as `.yard/context.json` in its directory has it. */
		context: z.array(ContextManifestEntry).default([]),
		/** Set while it is closed: off the canvas and the sidebar, its directory in the workspace's archive, reopenable. */
		closedAt: z.string().nullable(),
		/** Set while it is being deleted: it is off-limits, and its files are removed in the background. It then leaves the list. */
		deletingAt: z.string().nullable().default(null),
		/**
		 * When someone marked the finished project ready to merge ("I'm happy with this"): it leaves the active lists for
		 * the Ready to merge list, whose projects are queued for merge together. Cleared when its agent works again.
		 */
		readyToMergeAt: z.string().nullable().default(null),
		/** The project this one is a sub-project of; null at the top level. Sub-projects are full projects, not crew children. */
		parentId: z.string().nullable().default(null),
		/** Its sub-projects: the open ones and all of them (closed included). */
		childCount: z.object({ open: z.number().int(), total: z.number().int() }).default({ open: 0, total: 0 }),
		/** Created without starting: no agent turn has run yet. The first chat message or spec.md edit starts it. */
		unstarted: z.boolean(),
		/** Made from an old chat: listed under Earlier, with no directory or box until its next message. */
		convertedAt: z.string().nullable(),
		agent: z.object({ provider: AgentProvider.nullable(), model: z.string().nullable(), effort: z.string().nullable() }),
		repos: z.array(ContainerRepo),
		/** Checkouts in the project's directory that Yard did not make and could not adopt (an agent's own `git worktree add`). */
		unmanagedWorktrees: z.array(UnmanagedWorktree),
		/** The project's own limits for its box; each null field is the workspace's. */
		limits: ContainerLimits,
		/** How far its agent goes to verify its work, when the project has its own; null: the workspace's. */
		verificationDepth: ProjectVerificationDepth,
		/** Its place in the workspace's merge queue, while it is in it (failed included); null otherwise. */
		/** `into`: the branch the queue merges it into instead of its pull requests' base (a staging branch). */
		mergeQueue: z.object({ state: MergeQueueState, position: z.number().int(), error: z.string().nullable(), paused: z.boolean(), into: z.string().nullable().optional() }).nullable(),
		/** The workspace's reviewer on its last diff; null: not reviewed. */
		review: ProjectReview.nullable().default(null),
		additions: z.number().int(),
		deletions: z.number().int(),
		/** Enabled apps of the project's own layer, not promoted to the workspace: other projects do not see them. */
		projectApps: z.number().int().default(0),
		/** Files people attached to the project after it was made, oldest first. Its agent is told them at its next step. */
		attachments: z.array(ContainerAttachment).default([]),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "Container" });
export type Container = z.infer<typeof Container>;
/** Sub-projects just made, or a project's children. */
export const SubProjects = z.object({ containers: z.array(Container) }).meta({ id: "SubProjects" });

export const CreateContainerBody = z
	.object({
		/** What to build. The title is its first sentence unless one is given. Empty: the agent works from the linked context alone. */
		instructions: z.string().trim().max(20_000).default(""),
		/** False: the project and its worktrees are set up, but no agent turn runs until the first chat message or spec edit. */
		start: z.boolean().default(true),
		/** `direct` skips the spec: the agent starts working as soon as the project is set up. */
		flow: ContainerFlow.default("spec"),
		/** How its repositories are checked out; the workspace's `checkoutMode` when not given, and kept on the project. */
		checkoutMode: CheckoutMode.optional(),
		/** Direct mode: work on the workspace branch (the default) or on a new `ctr/<slug>` made in the same checkout. */
		directBranch: z.enum(["new", "workspace"]).optional(),
		title: z.string().trim().min(1).max(80).optional(),
		/** Make it a sub-project of this project of the same workspace (at most three levels deep). */
		parentId: z.string().max(40).optional(),
		blockIds: z.array(z.string()).max(100).default([]),
		/** The sheet `blockIds` are on. Null or absent: the first sheet (the workspace canvas). */
		sheetId: z.string().max(40).nullable().optional(),
		/** Context blocks of any tab, beside `blockIds`: those on `sheetId` are linked like `blockIds`, the others from their own tab (one the creator may open). */
		blocks: z.array(BlockRef).max(100).optional(),
		/** The doc the work was started from: the project keeps it (`sourceDocId`), and the doc shows the project as linked work. */
		docId: z.string().regex(/^doc_[0-9a-z]{6,40}$/).optional(),
		/** The passage of `docId` it was started from (a selection): the project's `started_from` link to the doc keeps it. */
		fromQuote: z.string().max(300).optional(),
		/**
		 * A stored thing the work was started from (a mod's `jira.issue`): it is given as context, linked `started_from`,
		 * and is `$from` for the mod actions that run on the project's events (`project.ready`, `project.done`).
		 */
		from: z.object({ kind: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/), id: z.string().min(1).max(64) }).optional(),
		/** Everything the work was started with in its context: docs, prototypes, files, other projects and research. The project keeps them and shows them, and each shows the project as linked work. */
		linkedItems: z.array(ProjectLink).max(100).optional(),
		/** Things given as context (a doc, a block of any tab, a prototype, a file): resolved with everything they depend on, linked and copied into the project. */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		/** Files given by their paths under the workspace home, read as the things they are. */
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		repos: z
			.array(
				z.object({
					repoId: z.string(),
					mode: z.enum(["worktree", "readonly"]).default("worktree"),
					/** The branch to start from instead of the one the workspace reads the repository at. */
					base: z
						.string()
						.trim()
						.min(1)
						.max(200)
						.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
						.optional(),
					/** An open pull request of the repository: the worktree checks out its head branch, so pushes update it. */
					pull: z.number().int().positive().optional(),
					/**
					 * Work directly on this existing branch of `origin` (one someone pushed): the worktree tracks it, so its
					 * commits are there and pushes update it. Its pull request goes to `base` (else the workspace's branch).
					 * With `mode: "readonly"`: read this branch of `origin` instead of the workspace's, checked out detached,
					 * with no branch of its own and no pull request. Not with `pull`.
					 */
					branch: z
						.string()
						.trim()
						.min(1)
						.max(200)
						.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
						.optional(),
				})
				.refine((r) => !(r.branch && r.pull), { message: "Give a branch or a pull request to work on, not both." }),
			)
			.max(20)
			.default([]),
		attachments: z.array(z.string().max(500)).max(20).default([]),
		/**
		 * "Write spec" on a spec block of the sheet `sheetId`: the block's Markdown becomes the project's `spec.md`, the
		 * blocks it is connected to join `blockIds` as context, and the block then mirrors the project (its `containerId`
		 * and `slug` are set). The project's agent completes the spec and waits for review.
		 */
		specBlockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
		/** Where to put the container block on the workspace canvas. */
		x: z.number().optional(),
		y: z.number().optional(),
		/** The chat message and the index of its spec action this project is created from: the card then says so. */
		fromChat: z.object({ chatId: z.string().max(64), messageId: z.string().max(64), index: z.number().int().min(0).max(50) }).optional(),
		/**
		 * Runs on: a machine of the workspace (one it added, not for one project only) the project's builds and commands run
		 * on, as its remote computer (`yard remote run`). Unset, or the workspace's own runner: the workspace machine.
		 */
		runnerId: z.string().max(64).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "CreateContainerBody" });

/** Rename a project, or (owners) give its box limits of its own; its box restarts with them. */
export const UpdateContainerBody = z
	.object({
		title: z.string().trim().min(1).max(80).optional(),
		limits: ContainerLimits.optional(),
		/** The project's own verification depth; null: the workspace's again. */
		verificationDepth: ProjectVerificationDepth.optional(),
		/** Move it under another project of the workspace (a sub-project), or back to the top level with null. */
		parentId: z.string().max(40).nullable().optional(),
		/** Mark a Done project ready to merge (it moves to the Ready to merge list), or put it back with false. */
		readyToMerge: z.boolean().optional(),
	})
	.refine((body) => body.title !== undefined || body.limits !== undefined || body.verificationDepth !== undefined || body.parentId !== undefined || body.readyToMerge !== undefined, "Nothing to change.")
	.meta({ id: "UpdateContainerBody" });
/** Repositories to check out in a project that exists: new ones, or read-only ones made writable (`worktree`). */
export const AttachContainerReposBody = z
	.object({
		repos: z
			.array(
				z.object({
					repoId: z.string(),
					mode: z.enum(["worktree", "readonly"]).default("worktree"),
					/** A repository the project does not have yet starts from this branch of `origin` (its pull request going into it) instead of the workspace's. */
					base: z
						.string()
						.trim()
						.min(1)
						.max(200)
						.regex(/^(?!-)[A-Za-z0-9._/-]+$/, "Not a branch name.")
						.optional(),
				}),
			)
			.min(1)
			.max(20),
	})
	.meta({ id: "AttachContainerReposBody" });
export const ContainerBlocksBody = z
	.object({
		blockIds: z.array(z.string()).max(100).default([]),
		/** Linking from a sheet other than the first. */
		sheetId: z.string().max(40).nullable().optional(),
		/** Things to link, as anything is given as context: each with everything it depends on (a doc and what it references). */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		/** Files to link by their paths under the workspace home, read as the things they are. */
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
	})
	.refine((body) => body.blockIds.length + (body.context?.length ?? 0) + (body.contextPaths?.length ?? 0) > 0, "give at least one block, thing or file")
	.meta({ id: "ContainerBlocksBody" });
export const StartContainerBody = AgentChoice.extend({
	/** `open-criteria`: a done project's agent works on the acceptance criteria that are still unticked. */
	focus: z.enum(["open-criteria"]).optional(),
}).meta({ id: "StartContainerBody" });
export const ContainerPrsBody = z
	.object({
		title: z.string().max(200).optional(),
		body: z.string().max(20_000).optional(),
		/** Open them although spec criteria are still open (as drafts). Without it the API answers 409 `criteria_open`. */
		allowOpenCriteria: z.boolean().optional(),
	})
	.meta({ id: "ContainerPrsBody" });
/** A branch name the merge queue may merge into: what `git check-ref-format --branch` takes, kept simple. */
export const MergeTargetBranch = z
	.string()
	.trim()
	.min(1)
	.max(200)
	.regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, "Use letters, digits, '.', '_', '-' and '/'.")
	.refine((name) => !name.includes("..") && !name.includes("//") && !name.endsWith("/") && !name.endsWith(".") && !name.endsWith(".lock") && !name.split("/").some((part) => part.startsWith(".")), "That is not a valid branch name.")
	.meta({ id: "MergeTargetBranch" });
export const ContainerMergeBody = z.object({ method: MergeMethod.default("squash") }).meta({ id: "ContainerMergeBody" });

/** A checkout the project lists under `unmanagedWorktrees`, by its `path`. */
export const UnmanagedWorktreeBody = z.object({ path: z.string().min(1).max(500) }).meta({ id: "UnmanagedWorktreeBody" });

/** The new name of a project worktree's branch (`git branch -m`), before it is pushed. */
export const RenameWorktreeBranchBody = z.object({ branch: z.string().min(1).max(250) }).meta({ id: "RenameWorktreeBranchBody" });

/** Removes a project worktree's checkout, its branch kept; `force` also when it has uncommitted files, which are lost. */
export const RemoveWorktreeBody = z.object({ force: z.boolean().optional() }).meta({ id: "RemoveWorktreeBody" });

export const MergeQueueItem = z
	.object({
		id: z.string(),
		containerId: z.string(),
		slug: z.string(),
		title: z.string(),
		state: MergeQueueState,
		/** 1 for the item being worked on or next, counting only active items; null once it is finished or failed. */
		position: z.number().int().nullable(),
		method: MergeMethod,
		closeAfter: z.boolean(),
		/** The branch it merges into instead of each pull request's base; null: the base. */
		into: z.string().nullable(),
		attempts: z.number().int(),
		error: z.string().nullable(),
		queuedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "MergeQueueItem" });
export type MergeQueueItem = z.infer<typeof MergeQueueItem>;
/** The active items in order, then failed ones, then the most recently finished. */
export const MergeQueue = z
	.object({
		items: z.array(MergeQueueItem),
		waitForChecks: z.boolean(),
		/** Paused by someone: nothing moves on until it is resumed. */
		paused: z.object({ at: z.string(), by: z.object({ id: z.string(), name: z.string() }).nullable() }).nullable(),
	})
	.meta({ id: "MergeQueue" });
export type MergeQueue = z.infer<typeof MergeQueue>;
export const EnqueueMergeBody = z
	.object({
		/** In the order they should be merged. */
		containerIds: z.array(z.string()).min(1).max(50),
		method: MergeMethod.default("squash"),
		/** Close each project after its pull requests are merged. */
		closeAfter: z.boolean().default(true),
		/** Queue projects whose spec still has open criteria (not blocked by the base branch) all the same: "Merge anyway". */
		force: z.boolean().optional(),
		/**
		 * Merge into this branch instead of each pull request's base, e.g. `staging`: it is made from the base on GitHub
		 * when it is missing, and each pull request is retargeted to it. Several projects merged there can then go to
		 * main together in one pull request.
		 */
		into: MergeTargetBranch.optional(),
		/**
		 * Merge into a new project instead: a project is made on a new branch from the base (`merge/<slug>`), its spec
		 * draft lists the queued projects with their pull requests and report summaries, and each pull request is merged
		 * into its branch. Its agent then summarizes the combined changes, and its pull request takes them all to the base
		 * together. Not with `into`.
		 */
		newProject: z.object({ title: z.string().trim().min(1).max(80).optional() }).optional(),
	})
	.refine((b) => !(b.into && b.newProject), { message: "Merge into a branch or a new project, not both.", path: ["newProject"] })
	.meta({ id: "EnqueueMergeBody" });
/** The waiting projects of the merge queue in their new order (`POST …/merge-queue/order`); those not named keep their order after them. */
export const MergeQueueOrderBody = z
	.object({ containerIds: z.array(z.string()).min(1).max(200) })
	.meta({ id: "MergeQueueOrderBody" });
/** What was queued, and why the others were not; the project made to merge into, when one was asked for. */
export const EnqueueMergeResult = z
	.object({ queue: MergeQueue, skipped: z.array(z.object({ containerId: z.string(), reason: z.string() })), project: z.object({ id: z.string(), slug: z.string(), title: z.string(), branch: z.string() }).optional() })
	.meta({ id: "EnqueueMergeResult" });

/** What `container.status` carries. */
export interface ContainerStatusEvent {
	workspaceId: string;
	containerId: string;
	slug: string;
	status: ContainerStatus;
	agentState: AgentState;
	error: string | null;
	errorAuth: boolean;
	/** `Container.errorDetail`. */
	errorDetail?: SetupFailureDetail | null;
	/** What the agent is doing right now; null when it is not running. */
	activity?: ContainerActivity | null;
	/** The step setup is at while the project is set up (`Container.setup`); null once it is done. */
	setup?: string | null;
	/** Only `activity` or `setup` changed: nothing has to be read again. */
	tick?: boolean;
	/** The background work still running, when it is known (absent: unchanged). */
	background?: ChatBackgroundProcess[];
	deleted?: boolean;
	/** Being deleted (`Container.deletingAt`): its files go in the background, then `deleted` follows. */
	deleting?: boolean;
	/** Closed (archived, reopenable): gone from the sidebar and the canvas like a deleted one, but still listed among closed ones. */
	closed?: boolean;
}
