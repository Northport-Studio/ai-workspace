/** What a chat is made of: its messages, actions, events and the live state of a turn. */
import { z } from "zod";
import { AgentLimitWindow, AgentProvider, AgentTodo, BackgroundProcess, BuiltinProvider, SubagentFields, ToolKind } from "./agent-events.ts";
import { AppName, AppSecretProposal, AppSpec } from "../protocol/hosting.ts";
import { EnvVarName, FlowStep } from "./monitors.ts";
import { Need } from "../needs.ts";

// ---- chat ----------------------------------------------------------------------------

/** `background`: the agent's turn ended (or waits) with work it started still running in the box; it resumes once that ends. */
/** `terminal`: the agent runs as its own CLI in a terminal (`POST /v1/chats/{id}/terminal`); messages sent to the chat are typed into it. */
export const ChatStatus = z.enum(["idle", "running", "awaiting_input", "error", "background", "terminal"]);
export type ChatStatus = z.infer<typeof ChatStatus>;

/** A background process a chat follows, and the turn that left it (`BackgroundProcess`). */
export const ChatBackgroundProcess = BackgroundProcess.extend({ turnId: z.string() }).meta({ id: "ChatBackgroundProcess" });
export type ChatBackgroundProcess = z.infer<typeof ChatBackgroundProcess>;

/** `input` and `output`: the tool call as the agent sent it and what came back, clipped; absent on older messages. */
/** `parent`: the subagent (its launching tool call's id) that took this step; absent for the main agent's own steps. */
export const ChatActivity = z
	.object({ id: z.string(), kind: ToolKind, label: z.string(), detail: z.string().optional(), ok: z.boolean().optional(), done: z.boolean(), input: z.string().optional(), output: z.string().optional(), parent: z.string().optional() })
	.meta({ id: "ChatActivity" });
export type ChatActivity = z.infer<typeof ChatActivity>;

/**
 * A subagent of a turn. Its steps are the turn's activity with `parent` = `id`. `text`: what it wrote, clipped.
 * `canStop`: it runs and its agent CLI can stop it alone.
 */
export const ChatSubagent = z
	.object({ ...SubagentFields.shape, startedAt: z.string(), endedAt: z.string().optional(), text: z.string().optional(), canStop: z.boolean() })
	.meta({ id: "ChatSubagent" });
export type ChatSubagent = z.infer<typeof ChatSubagent>;

/** The picture of one option of a question: a workspace path, drawn as an image (raster, SVG) or in a sandboxed frame (HTML). */
export const ChatOptionMediaDto = z.object({ option: z.string(), kind: z.enum(["image", "svg", "html"]), path: z.string() });
export const ChatQuestionDto = z.object({ id: z.string(), question: z.string(), type: z.enum(["choice", "multi", "text"]), options: z.array(z.string()).optional(), media: z.array(ChatOptionMediaDto).optional(), recommended: z.string().optional(), why: z.string().optional(), links: z.array(z.object({ label: z.string(), url: z.string() })).optional(), area: z.string().optional(), progress: z.string().optional() });

/**
 * Something an agent offers the person instead of doing it: send the
 * request to the people who build Yard, connect what is missing, change a
 * workspace setting, or a project to create (the "Create spec" dialog, filled in). Written by the
 * agent as a fenced ```json chat-actions block at the end of a reply.
 */
export const ChatAction = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("feedback"),
		title: z.string().max(140),
		summary: z.string().max(2000),
		/** `environment`: something the box or runner lacks (a package, a GPU, a device), sent as a problem for Yard to fix. Any other value is ignored, so the card still renders as ordinary feedback. */
		area: z.preprocess((value) => (value === "environment" ? value : undefined), z.enum(["environment"]).optional()),
	}),
	z.object({
		kind: z.literal("configure"),
		/** The settings that change it: the workspace's Runner tab (move the workspace, the GPU), its Resources tab (CPU, memory, `/dev/shm`), or this project's own limits there. */
		target: z.enum(["workspace-runner", "workspace-resources", "project-resources"]),
		label: z.string().max(140),
		/** One sentence on what to change. */
		text: z.string().max(500),
	}),
	z.object({
		kind: z.literal("connect"),
		target: z.enum(["agent", "github", "storage", "runner", "integration"]),
		label: z.string().max(140),
		/** For `integration`: which one, e.g. `luma`. */
		integration: z.string().max(40).optional(),
	}),
	z.object({
		kind: z.literal("spec"),
		/** What the project is, shown on the card. */
		title: z.string().max(140),
		/** What goes into the Create spec dialog's instructions. */
		instructions: z.string().max(4000),
		/** Workspace canvas block ids to link as context. */
		blocks: z.array(z.string().max(64)).max(30).default([]),
		/** Repository slugs (directory names under repos/) to open as worktrees. */
		repos: z.array(z.string().max(100)).max(10).default([]),
		/** Files under the workspace home (e.g. uploads/logo.png) to attach. */
		files: z.array(z.string().max(500)).max(20).default([]),
		/** Names the card mentions (or blocks past the cap) that could not be linked as context; the card warns about them. */
		unresolved: z.array(z.string().max(200)).max(30).default([]),
	}),
	z.object({
		kind: z.literal("app"),
		/** Repository slug (directory name under repos/) the app runs from. */
		repo: z.string().min(1).max(100),
		name: AppName,
		/** The app as the agent proposes it; the person edits it on the card before saving. */
		spec: AppSpec,
		/**
		 * Secrets the app needs, by name only: one with `generate` is made when the card is saved (an encryption key, a
		 * session secret), one without is left for the person to type. Plain values and links to sibling apps
		 * (`{{app.api.url}}/api/v1`) go in `spec.env`.
		 */
		secrets: z.array(AppSecretProposal).max(40).optional(),
		/** One line on what the agent saw, e.g. "apps/web/package.json has vite dev". */
		why: z.string().max(500).optional(),
		/** Slug of the project the setup was started from: the card then also offers to save to that project. */
		project: z.string().max(100).optional(),
	}),
	/**
	 * A monitor the agent proposes (docs/monitors.md): a flow, a cron monitor or an environment, shown as a card the
	 * person confirms; nothing exists until they do, and what then exists is a draft in the document the chat is on
	 * (in a project's chat: a draft of the project), turned on by a person. An environment carries plain values only:
	 * secrets are named in `secrets`, made without a value, and the person fills them in.
	 */
	z.object({
		kind: z.literal("monitor"),
		monitor: z.enum(["flow", "cron", "environment"]),
		name: z.string().trim().min(1).max(200),
		/** One line on why, e.g. "checks the checkout API after each deploy". */
		why: z.string().max(500).optional(),
		/** flow: its steps, and a schedule (`5m`, cron) or none. */
		steps: z.array(FlowStep).max(50).optional(),
		schedule: z.string().max(100).optional(),
		timezone: z.string().max(64).optional(),
		/** flow: the environment it runs with, by name. */
		environment: z.string().max(64).optional(),
		/** cron: minutes of grace and the longest a run may take. */
		graceSeconds: z.number().int().min(0).max(86_400).optional(),
		maxRuntimeSeconds: z.number().int().min(1).max(604_800).optional(),
		/** environment: plain variables. */
		variables: z.array(z.object({ name: EnvVarName, value: z.string().max(10_000) })).max(100).optional(),
		/** environment: secret variables by name only; the person sets their values. */
		secrets: z.array(EnvVarName).max(50).optional(),
	}),
	/**
	 * A next step an investigation's agent suggests at the end of its reply, shown as a "Suggested next step" card:
	 * `suggest` is the way it would go on (start work, write a spec, build a prototype). Each button calls
	 * `POST /v1/investigations/{id}/continue` with `title` as the `suggestion`.
	 */
	z.object({
		kind: z.literal("next"),
		title: z.string().trim().min(1).max(140),
		/** One or two sentences on why this is the step to take. */
		why: z.string().max(500).default(""),
		suggest: z.enum(["work", "spec", "prototype"]),
	}),
	/**
	 * What a project needs from a machine (`yard needs set`, docs/runner.md → Remote runs): posted by Yard as a system
	 * line in the project's chat. The card lists the org's runners that could run its checks and lets a person pick one.
	 */
	z.object({
		kind: z.literal("needs"),
		need: Need,
	}),
	/**
	 * "This could be a mod" (prototype "mod-suggest"): something asked for again and again that a mod would do without
	 * asking. Make the mod opens Make a mod filled in with it, in place; Just for me makes it the person's own; Not now
	 * hides the topic for a week and Never for good, both kept per member (`Preferences.modSuggest`).
	 */
	z.object({
		kind: z.literal("mod"),
		name: z.string().trim().min(1).max(60),
		/** What the mod would do, in a sentence or two: the first message the agent that makes it gets. */
		what: z.string().trim().min(1).max(1000),
		/** What it adds, as chips: "chat card", "/payout command", "uses: stripe CLI". */
		parts: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
		/** Who gets it when made: the org, this workspace (the default) or only the person ("Just for me" is always offered). */
		for: z.enum(["org", "workspace", "user"]).default("workspace"),
		/** The key it would use and whose it stays: "Stripe key", `org` ("the Stripe key stays the org's, nobody sees it"). */
		key: z.object({ name: z.string().trim().min(1).max(60), owner: z.enum(["org", "workspace", "user"]) }).optional(),
		/** What it is about, in a word or two ("payouts"): Never and Not now are kept for this topic. Not set: the name. */
		topic: z.string().trim().min(1).max(40).optional(),
		/** How many times this week the person asked for it ("suggested · 3rd time this week"). */
		count: z.number().int().min(1).max(99).optional(),
	}),
]);
export type ChatAction = z.infer<typeof ChatAction>;

/** The runner of the workspace feedback was sent from, as the API knows it: what the Yard team needs to fix the environment without going onto the machine. */
export const FeedbackRunner = z
	.object({
		kind: z.enum(["official", "official-pro", "org", "personal"]),
		version: z.string().max(40).nullable(),
		/** `process`: the runner's direct mode, without boxes. Null while the runner has not reported it. */
		driver: z.enum(["docker", "process"]).nullable(),
		os: z.string().max(40).nullable(),
		arch: z.string().max(40).nullable(),
		/** The runner's machine has a GPU. */
		gpu: z.boolean(),
		/** The workspace's boxes get it. */
		useGpu: z.boolean(),
		/** The runner's machine has `/dev/kvm` (an Android emulator can run). Left out by runners and feedback from before it. */
		kvm: z.boolean().optional(),
		/** The workspace's boxes get it. */
		useKvm: z.boolean().optional(),
	})
	.meta({ id: "FeedbackRunner" });
export type FeedbackRunner = z.infer<typeof FeedbackRunner>;

/** Where feedback was sent from. Ids are kept only when the sender can see what they name; `area` and `runner` are set by the API, never taken from the request. */
export const FeedbackContext = z
	.object({
		/** `environment`: something the workspace's box or runner lacks. */
		area: z.enum(["environment"]).optional(),
		runner: FeedbackRunner.optional(),
		/** `agent`: sent by an agent from its box (`yard feedback`), on behalf of the person whose turn it was. Set by the API. */
		by: z.enum(["agent"]).optional(),
		/** The page, without its query string. */
		path: z.string().max(300).optional(),
		orgId: z.string().max(64).optional(),
		workspaceId: z.string().max(64).optional(),
		containerId: z.string().max(64).optional(),
		appVersion: z.string().max(40).optional(),
		viewport: z.object({ w: z.number().int().min(0).max(20000), h: z.number().int().min(0).max(20000) }).optional(),
	})
	.meta({ id: "FeedbackContext" });
export type FeedbackContext = z.infer<typeof FeedbackContext>;

export const FeedbackBody = z
	.object({
		kind: z.enum(["feature", "bug", "other"]),
		/** Optional: the details stand in for it. A title and details both empty is refused (`feedback_empty`). */
		title: z.string().trim().max(140).default(""),
		body: z.string().trim().max(5000).default(""),
		workspaceId: z.string().optional(),
		chatId: z.string().optional(),
		/** The agent message whose action this answers. */
		messageId: z.string().optional(),
		/** `environment`: an agent's suggestion about something its box lacks. The API adds the workspace runner's details. */
		area: z.enum(["environment"]).optional(),
		/** Where it was sent from (the Feedback button). */
		context: FeedbackContext.optional(),
	})
	.meta({ id: "FeedbackBody" });
/**
 * Something made from a feedback entry in its workspace: a project, a prototype block in its library, or a ticket (a
 * task of the workspace). `removed`: the project or the ticket was deleted, or the document the prototype was in is gone.
 */
export const FeedbackLink = z
	.object({
		kind: z.enum(["project", "prototype", "task"]),
		/** The project's id, the prototype block's, or the task's. */
		id: z.string(),
		title: z.string(),
		/** A project's slug, for its address. */
		slug: z.string().nullable(),
		/** A ticket's reference: `T-42`. */
		ref: z.string().nullable().optional(),
		/** The document a prototype is in (null: the workspace's own). */
		sheetId: z.string().nullable(),
		by: z.object({ id: z.string(), name: z.string() }).nullable(),
		at: z.string(),
		removed: z.boolean(),
	})
	.meta({ id: "FeedbackLink" });
export type FeedbackLink = z.infer<typeof FeedbackLink>;

export const Feedback = z
	.object({
		id: z.string(),
		kind: z.string(),
		title: z.string(),
		body: z.string(),
		author: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
		workspaceId: z.string().nullable(),
		chatId: z.string().nullable(),
		messageId: z.string().nullable(),
		status: z.enum(["new", "seen", "in_progress", "done"]),
		/** Put away by an instance admin; null while it is in the inbox. */
		archivedAt: z.string().nullable(),
		context: FeedbackContext.nullable(),
		/** Its copy in the connected workspace's feedback, with what was made from it there; null when no workspace is connected or it never arrived there. */
		entry: z.object({ id: z.string(), made: z.array(FeedbackLink) }).nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "Feedback" });

/** An app saved from a chat card: which action (`index`), to which layer, by whom. `containerId`: the project, for the project layer. */
export const ChatAppSaved = z
	.object({ index: z.number().int(), layer: z.enum(["workspace", "project"]), containerId: z.string().nullable(), name: z.string(), savedBy: z.string(), at: z.string() })
	.meta({ id: "ChatAppSaved" });
export type ChatAppSaved = z.infer<typeof ChatAppSaved>;

export const ChatMonitorCreated = z
	.object({ index: z.number().int(), monitor: z.enum(["flow", "cron", "environment"]), id: z.string(), createdBy: z.string(), at: z.string() })
	.meta({ id: "ChatMonitorCreated" });
export type ChatMonitorCreated = z.infer<typeof ChatMonitorCreated>;

/**
 * Confirming a monitor card, as the person edited it (the name, and for a flow its schedule). The monitor is made as
 * a draft with its block in the workspace's own document, or, in a project's chat, as a draft of that project.
 * `active` is no longer used: a draft is turned on from its block.
 */
export const ConfirmMonitorProposalBody = z
	.object({ name: z.string().trim().min(1).max(200).optional(), schedule: z.string().max(100).nullable().optional(), active: z.boolean().optional() })
	.meta({ id: "ConfirmMonitorProposalBody" });

/** `sheetId`: set when the block is in another document than the one the message was sent from (null: the workspace's own). */
export const ChatContextRef = z.object({ id: z.string(), type: z.string(), title: z.string(), sheetId: z.string().nullable().optional() });

/** A block, named with the document it is in: a canvas, or (`sheetId` null) the workspace's own, which holds its docs' library. */
export const BlockRef = z.object({ sheetId: z.string().max(40).nullable(), blockId: z.string().min(1).max(200) }).meta({ id: "BlockRef" });
export type BlockRef = z.infer<typeof BlockRef>;
export type ChatContextRef = z.infer<typeof ChatContextRef>;

/** Something that happened to a project's branch, shown as a line in its chats. */
export const ChatGitEvent = z
	.object({
		kind: z.enum(["pushed", "pr_opened", "pr_merged", "pr_closed", "pr_reopened", "pr_conflicting"]),
		repo: z.string(),
		branch: z.string(),
		base: z.string().optional(),
		commits: z.number().int().optional(),
		number: z.number().int().optional(),
		url: z.string().optional(),
		/** A Yard name, or a GitHub login when `onGitHub`. Null: not known (an agent's or a terminal's push). */
		by: z.string().nullable(),
		onGitHub: z.boolean(),
		/** The spec criteria still open when it was pushed or opened (`1 of 3 criteria still open: “…”`), said after it. */
		openCriteria: z.string().optional(),
	})
	.meta({ id: "ChatGitEvent" });
export type ChatGitEvent = z.infer<typeof ChatGitEvent>;

/** Why a turn waits in its runner's queue: every slot is taken, or the runner is overloaded. */
export const QueueReason = z.enum(["concurrency", "load"]);
export type QueueReason = z.infer<typeof QueueReason>;

/** A system line about the runner's load: the turn waits for it (`queued`), it started, or the project's box was paused or restarted. */
export const ChatLoadNotice = z
	.object({
		state: z.enum(["queued", "started", "paused", "restarted", "expired"]),
		position: z.number().int().optional(),
		cpuPercent: z.number().nullable().optional(),
		memPercent: z.number().nullable().optional(),
	})
	.meta({ id: "ChatLoadNotice" });
export type ChatLoadNotice = z.infer<typeof ChatLoadNotice>;

/** A system line saying the agent account ran out of AI usage. `held`: messages wait for it (Resume puts them back in the queue); false once usage is back. */
export const ChatUsageNotice = z.object({ resetsAt: z.string().nullable(), held: z.boolean() }).meta({ id: "ChatUsageNotice" });
export type ChatUsageNotice = z.infer<typeof ChatUsageNotice>;

/** A system line saying the kernel ended a command in the project's box because the box reached its memory limit. `count`: kills merged into this line. */
export const ChatMemoryNotice = z
	.object({ command: z.string().nullable(), limitBytes: z.number().nullable(), peakBytes: z.number().nullable(), count: z.number().int().optional() })
	.meta({ id: "ChatMemoryNotice" });
export type ChatMemoryNotice = z.infer<typeof ChatMemoryNotice>;

/** A system line saying a project's box is small for heavy checks: what it got (null: no limit), said once per limit setting. */
export const ChatResourcesNotice = z
	.object({ cpus: z.number().nullable(), memoryMb: z.number().nullable(), shmMb: z.number() })
	.meta({ id: "ChatResourcesNotice" });
export type ChatResourcesNotice = z.infer<typeof ChatResourcesNotice>;

/**
 * What one agent turn used, as its CLI reported it. `costUsd` is null when the CLI reports no cost. `contextTokens` and
 * `contextWindow`: how full its context was at the end of the turn, of how much; absent when the CLI did not say.
 */
export const ChatTurnUsage = z
	.object({ inputTokens: z.number(), outputTokens: z.number(), cacheReadTokens: z.number(), cacheWriteTokens: z.number(), costUsd: z.number().nullable(), contextTokens: z.number().nullable().optional(), contextWindow: z.number().nullable().optional() })
	.meta({ id: "ChatTurnUsage" });
export type ChatTurnUsage = z.infer<typeof ChatTurnUsage>;

/** The latest plan-limit windows an agent account reported, and when (they are only seen during turns). */
export const AgentLimits = z
	.object({ provider: BuiltinProvider, accountId: z.string().nullable(), windows: z.array(AgentLimitWindow), observedAt: z.string() })
	.meta({ id: "AgentLimits" });
export type AgentLimits = z.infer<typeof AgentLimits>;

/** A chat's AI usage: its turns' tokens and cost summed, and, for the chat's owner only, their account's plan limits. */
export const ChatUsage = z
	.object({
		chatId: z.string(),
		totals: ChatTurnUsage.extend({ turns: z.number().int() }),
		limits: AgentLimits.nullable(),
		/** How full the context was at the end of the chat's last turn that said. Null: no data, and no ring is shown. */
		context: z.object({ tokens: z.number(), window: z.number().nullable() }).nullable().optional(),
	})
	.meta({ id: "ChatUsage" });
export type ChatUsage = z.infer<typeof ChatUsage>;

/** A project created from a chat with `yard project create`, and its place in the web app (`href`, a path). */
export const ChatFollowUp = z.object({ containerId: z.string(), slug: z.string(), title: z.string(), href: z.string() }).meta({ id: "ChatFollowUp" });
export type ChatFollowUp = z.infer<typeof ChatFollowUp>;

/** Another project of the workspace a chat message came from or went to (`yard project message`), and its place in the web app. */
/** A user message another chat's agent sent (`yard chat message`): the chat it came from. */
export const ChatFromChat = z
	.object({
		chatId: z.string(),
		title: z.string(),
		scope: z.enum(["workspace", "doc", "prototype", "project", "investigation", "canvas"]),
		/** Sent by this workspace agent to another (`yard chat message agent:<name>`), by name. */
		agentId: z.string().optional(),
		agentName: z.string().optional(),
		/** It answers a message: its turn wakes nobody. */
		reply: z.boolean().optional(),
	})
	.meta({ id: "ChatFromChat" });
export type ChatFromChat = z.infer<typeof ChatFromChat>;

export const ChatProjectRef = z
	.object({
		containerId: z.string(),
		slug: z.string(),
		title: z.string(),
		href: z.string(),
		/** What the sending project is to this one (a message from its family): its parent, a sibling, or one of its sub-projects. */
		relation: z.enum(["parent", "sibling", "sub-project"]).optional(),
	})
	.meta({ id: "ChatProjectRef" });
export type ChatProjectRef = z.infer<typeof ChatProjectRef>;

/** What a turn filed into the workspace's library (`yard-canvas file`): each block with its title and the folder it went to, and the doc the chat is on. */
export const ChatFiledAction = z
	.object({
		kind: z.literal("filed"),
		items: z.array(z.object({ blockId: z.string(), title: z.string(), folder: z.string() })),
		docId: z.string().optional(),
	})
	.meta({ id: "ChatFiledAction" });
export type ChatFiledAction = z.infer<typeof ChatFiledAction>;

/** A step of a plan an agent proposed (`chat-steps`), and how far it is. `chatId`: the child that runs it. */
export const ChatStepRun = z
	.object({
		id: z.string(),
		title: z.string(),
		task: z.string(),
		rule: z.string().optional(),
		agent: z.string().optional(),
		after: z.array(z.string()).optional(),
		state: z.enum(["proposed", "waiting", "running", "done", "failed", "stopped", "skipped"]),
		chatId: z.string().nullable(),
		/** Why it did not start. */
		error: z.string().optional(),
	})
	.meta({ id: "ChatStepRun" });
export type ChatStepRun = z.infer<typeof ChatStepRun>;

/** What an agent found (`chat-findings`), and who found it, with a verdict. */
export const ChatFindingDto = z
	.object({ finding: z.string(), by: z.string().optional(), verdict: z.enum(["confirmed", "rejected", "unsure"]), path: z.string().optional(), line: z.number().int().optional(), note: z.string().optional() })
	.meta({ id: "ChatFinding" });

/**
 * A live remote agent session (plan 20): an agent called onto another computer works there in a folder of its own,
 * and the calling chat's card follows it while it runs (its last words, steps and command output), then shows its
 * summary. `chatId` is the session's child chat, which holds the whole conversation.
 */
export const RemoteSessionCard = z
	.object({
		chatId: z.string(),
		title: z.string(),
		agent: z.string(),
		computer: z.string(),
		/** Its folder on that computer, once the session has made it; kept there after the session for review. */
		folder: z.string().nullable(),
		state: z.enum(["starting", "running", "done", "failed", "stopped"]),
		/** The end of what the agent is saying now (running), or the start of its reply (ended). */
		text: z.string(),
		/** Its latest steps, oldest first. */
		steps: z.array(z.object({ label: z.string(), kind: ToolKind, done: z.boolean(), ok: z.boolean().optional() })),
		/** The last lines a command it ran printed. */
		output: z.array(z.string()),
		/** Once ended: what the agent said it did, short. */
		summary: z.string().nullable(),
		updatedAt: z.string(),
	})
	.meta({ id: "RemoteSessionCard" });
export type RemoteSessionCard = z.infer<typeof RemoteSessionCard>;

/**
 * Something a chat is attached to: it is that item's, automation's or research's chat too. `state`: the item's status;
 * an automation's `draft`, `on` or `off`; the category research is filed under.
 */
export const ChatAttachment = z
	.object({
		kind: z.enum(["item", "automation", "research"]),
		objectId: z.string(),
		/** The item's id, or the automation's; the doc's for research. */
		id: z.string(),
		/** `SHED-41`; null for anything else. */
		key: z.string().nullable(),
		title: z.string(),
		state: z.string().nullable(),
	})
	.meta({ id: "ChatAttachment" });
export type ChatAttachment = z.infer<typeof ChatAttachment>;

export const ChatMessage = z
	.object({
		id: z.string(),
		chatId: z.string(),
		seq: z.number().int(),
		role: z.enum(["user", "agent", "system"]),
		/** Who wrote a user message. */
		author: z.object({ id: z.string(), name: z.string() }).nullable(),
		text: z.string(),
		/** Blocks the sender attached as context. */
		context: z.array(ChatContextRef),
		attachments: z.array(z.string()),
		/** Agent messages: what it did while writing this. */
		activity: z.array(ChatActivity),
		/** Agent messages: the subagents it handed work to. */
		subagents: z.array(ChatSubagent),
		questions: z.array(ChatQuestionDto),
		/** Offers the agent made instead of doing something itself. */
		actions: z.array(ChatAction),
		/** Ids of feedback already sent from this message's actions. */
		feedbackSent: z.array(z.string()),
		/** Projects created from this message's spec actions, oldest first: `index` is the action's place in `actions`. */
		specsCreated: z.array(z.object({ index: z.number().int(), containerId: z.string() })),
		/** Apps saved from this message's app actions, oldest first: the same card may be saved again (it replaces the config). */
		appsSaved: z.array(ChatAppSaved).default([]),
		/** Indexes of app actions the person skipped. */
		appsSkipped: z.array(z.number().int()).default([]),
		/** Monitors created from this message's monitor actions. */
		monitorsCreated: z.array(ChatMonitorCreated).default([]),
		/** Indexes of monitor actions the person skipped. */
		monitorsSkipped: z.array(z.number().int()).default([]),
		/**
		 * Set on a failed turn. `auth` means the sender's agent account needs signing in again. `interrupted`: the turn
		 * was cut off by its runner going away and was not carried on by itself; Resume continues it. `accountId`: with
		 * `auth`, the account that was refused, so the notice signs that one in again. `code`: the error code that stopped
		 * the turn before it started (`vault_missing`, `runner_outdated`, `runner_offline`, …), so the notice can offer
		 * the fix. `runnerId`: with `vault_missing` or `runner_outdated`, the runner that could not open the secrets.
		 */
		error: z.object({ message: z.string(), auth: z.boolean(), interrupted: z.boolean().optional(), accountId: z.string().optional(), code: z.string().optional(), runnerId: z.string().optional() }).nullable(),
		cancelled: z.boolean(),
		agent: z.object({ provider: AgentProvider, model: z.string().nullable() }).nullable(),
		/** Agent messages: the workspace's agent that wrote it, the rule that picked it ("From the rule …"), and the effort it ran at. */
		workspaceAgentId: z.string().nullable().optional(),
		ruleId: z.string().nullable().optional(),
		effort: z.string().nullable().optional(),
		/** An agent-to-agent card: who it is from, and who it is for. */
		fromAgentId: z.string().nullable().optional(),
		toAgentId: z.string().nullable().optional(),
		/** Agent messages: the steps it proposes, as they stand. */
		steps: z.array(ChatStepRun).optional(),
		findings: z.array(ChatFindingDto).optional(),
		/** A system line: another agent or account takes the chat on, told the messages it had not seen. */
		handoff: z.object({ to: z.string(), messages: z.number().int() }).optional(),
		/** A system line for "Ask another agent", with its child chat. Not told to the first agent until sent. */
		secondOpinion: z.object({ chatId: z.string(), state: z.enum(["asked", "answered", "sent", "dismissed"]) }).optional(),
		/** A system line about a child this chat started. */
		childChat: z.object({ chatId: z.string(), title: z.string() }).optional(),
		/** A system line about an agent working on another computer, followed live: its session card. */
		remoteSession: RemoteSessionCard.optional(),
		/** A system line: the agent proposed a change to an action (`yard action propose|create`). Its card has Apply and View diff. */
		actionVersion: z.object({ actionId: z.string(), versionId: z.string(), title: z.string(), branch: z.string(), files: z.array(z.object({ path: z.string(), added: z.number().int(), removed: z.number().int() })), problems: z.array(z.string()) }).optional(),
		/** A system line: the agent called an action as a tool (`yard action run`). Its card follows the run. */
		actionRun: z.object({ actionId: z.string(), runId: z.string(), title: z.string(), toolName: z.string(), params: z.record(z.string(), z.string()) }).optional(),
		/** A system line: an agent-to-agent exchange stopped at this limit. */
		turnLimit: z.number().int().optional(),
		/** A system line saying a rule fell through to the next agent or account, and why. */
		crewFallthrough: z.object({ to: z.string(), skipped: z.array(z.object({ name: z.string(), why: z.enum(["disabled", "signed_out", "out_of_usage", "no_account"]) })) }).optional(),
		/** System lines about the project's branches. */
		git: ChatGitEvent.nullable(),
		/** System lines about the runner's load. */
		load: ChatLoadNotice.nullable(),
		/** System lines about the agent account running out of AI usage. */
		usage: ChatUsageNotice.nullable(),
		/** A user message that was pushed into a running turn (steered) rather than starting one of its own. */
		steered: z.boolean().optional(),
		/** Typed into the agent's terminal session (`terminal`) rather than sent from the chat; or, on a system line, about that session. */
		via: z.enum(["terminal"]).optional(),
		/** An agent message that is the reply so far: a message was steered into the turn, which goes on. */
		continued: z.boolean().optional(),
		/** A system line Yard posted when it carried a turn on (interrupted, background ended, processes stopped), or an agent reply cut off and carried on by itself. */
		resume: z.boolean().optional(),
		/** System lines about a command killed for memory. */
		memory: ChatMemoryNotice.nullable(),
		/** System lines saying the project's box is small for heavy checks. */
		resources: ChatResourcesNotice.nullable().default(null),
		/** A system line saying an agent created a follow-up project from this chat (`yard project create`): where it is. */
		followUp: ChatFollowUp.optional(),
		/** A system line: the chat made, or was attached to, this. Shown as a live card. */
		attached: ChatAttachment.extend({ verb: z.enum(["made", "attached"]) }).optional(),
		/** A user message another project's agent sent with `yard project message`: that project. */
		fromProject: ChatProjectRef.optional(),
		/** A user message another chat's agent sent with `yard chat message`: that chat. */
		fromChat: ChatFromChat.optional(),
		/** A system line saying an agent of this chat sent a message to another project: which one. */
		sentTo: ChatProjectRef.optional(),
		/** Agent messages: what the turn used. Null on older messages and on turns that never reached the agent. */
		turnUsage: ChatTurnUsage.nullable(),
		/** Agent messages of a turn on a board: what it filed into the board's folders. */
		filed: ChatFiledAction.optional(),
		createdAt: z.string(),
	})
	.meta({ id: "ChatMessage" });
export type ChatMessage = z.infer<typeof ChatMessage>;

export const ChatQueueItem = z
	/**
	 * `held`: waiting for the agent account's AI usage to come back. `steerable`: a chat message that may be pushed into
	 * a running turn (not held, not a "carry on" after an interruption, not a spec draft or implementation); whether the
	 * turn takes one now is `ChatLive.canSteer`. `editable`: its words can be changed while it waits (not one Yard queued
	 * itself to carry on a turn).
	 */
	.object({ id: z.string(), chatId: z.string(), author: z.object({ id: z.string(), name: z.string() }), text: z.string(), held: z.boolean(), steerable: z.boolean(), editable: z.boolean(), createdAt: z.string() })
	.meta({ id: "ChatQueueItem" });
export type ChatQueueItem = z.infer<typeof ChatQueueItem>;

/** The turn in progress: enough to draw the streaming reply after a reload. */
export const ChatLive = z
	.object({
		turnId: z.string(),
		text: z.string(),
		activity: z.array(ChatActivity),
		subagents: z.array(ChatSubagent),
		todos: z.array(AgentTodo),
		queuedPosition: z.number().int().nullable(),
		/** Why it waits, while it does; with the runner's CPU and memory when it waits for load. */
		queuedReason: QueueReason.nullable(),
		load: z.object({ cpuPercent: z.number().nullable(), memPercent: z.number().nullable() }).nullable(),
		startedBy: z.string(),
		/** A queued message can be pushed into this turn now (steered): it runs, on an agent and a runner that take one. */
		canSteer: z.boolean(),
		/**
		 * The agent runs in a terminal session: the terminal to attach to (the owner types, others watch), and whether
		 * its CLI is answering now (`busy`: Stop interrupts it; messages wait until it is done).
		 */
		terminal: z.object({ terminalId: z.string(), busy: z.boolean().optional() }).optional(),
	})
	.meta({ id: "ChatLive" });
export type ChatLive = z.infer<typeof ChatLive>;
