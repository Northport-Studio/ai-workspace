import { z } from "zod";
import { PROGRESS_STATES, type ProjectProgress as ParsedProgress } from "../progress.ts";
import { AgentLimitWindow, AgentProvider, AgentTodo, BuiltinProvider, BackgroundProcess, isModProvider, SubagentFields, ToolKind } from "./agent-events.ts";
import { TestRun } from "./test-runs.ts";
import { AppName, AppSecretProposal, AppSpec } from "../protocol/hosting.ts";
import { TestFailure } from "./tests.ts";
import { EnvVarName, FlowStep } from "./monitors.ts";
import { SealedSecretCopy } from "./vault.ts";
import { CheckoutMode, VerificationDepth } from "./workspace.ts";
import { CONTEXT_LIMIT, ContextEntity, ContextManifestEntry, ContextPath } from "./context.ts";
import { Need } from "../needs.ts";

/** `VerificationDepth` where it may be null: a named schema would lose its null in the generated client. */
const ProjectVerificationDepth = z.enum(VerificationDepth.options).nullable();

/**
 * The agent CLIs Yard can run, and what each lets you choose. `defaultModel` is what a turn runs with when nobody picked
 * one; empty (Codex): none is passed, and the CLI runs the default of the account's plan. Codex's models here are the
 * ones its CLI lists by default (`codex debug models`); the API replaces them with what the CLI offers the person's
 * account once it said (`agent_account.models`).
 */
export interface AgentCapabilities {
	/** It takes an effort setting. */
	effort: boolean;
	/** It reads a further message while a turn runs. */
	steering: boolean;
	/** One subagent can be stopped without stopping the turn. */
	subagents: boolean;
	/** Its own CLI runs in a terminal session. */
	terminal: boolean;
	/** It says how full its context is. */
	contextUsage: boolean;
	/** It reports the account's plan-limit windows. */
	subscriptionUsage: boolean;
	/** Its CLI says which models it offers an account: a model outside that list is not asked for. */
	modelDiscovery: boolean;
	/** It runs with no account to sign in to (the scripted agent of the tests). */
	noAccount?: boolean;
}

export const AGENT_CATALOG: { provider: AgentProvider; name: string; /** `none`: API keys only, there is no sign-in to run. `experimental`: not yet run against the real service; say so wherever it is offered. */
	login: "code" | "device" | "none"; models: { id: string; name: string }[]; defaultModel: string; efforts: string[]; capabilities: AgentCapabilities; experimental?: boolean }[] = [
	{ provider: "claude", name: "Claude Code", login: "code", models: [{ id: "fable", name: "Fable" }, { id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }], defaultModel: "opus", efforts: ["low", "medium", "high"], capabilities: { effort: true, steering: true, subagents: true, terminal: true, contextUsage: true, subscriptionUsage: true, modelDiscovery: false } },
	{
		provider: "codex",
		name: "Codex",
		login: "device",
		models: [
			{ id: "gpt-6.1-sol", name: "GPT-6.1-Sol" },
			{ id: "gpt-6-astra", name: "GPT-6-Astra" },
			{ id: "gpt-6-sol", name: "GPT-6-Sol" },
			{ id: "gpt-6-luna", name: "GPT-6-Luna" },
			{ id: "gpt-5.6-sol", name: "GPT-5.6-Sol" },
			{ id: "gpt-5.6-terra", name: "GPT-5.6-Terra" },
			{ id: "gpt-5.6-luna", name: "GPT-5.6-Luna" },
			{ id: "gpt-5.5", name: "GPT-5.5" },
		],
		defaultModel: "",
		efforts: ["low", "medium", "high", "xhigh"],
		capabilities: { effort: true, steering: false, subagents: false, terminal: true, contextUsage: true, subscriptionUsage: false, modelDiscovery: true },
	},
	{ provider: "cursor", name: "Cursor", login: "code", models: [{ id: "auto", name: "Auto" }], defaultModel: "auto", efforts: [], capabilities: { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
	// Through the ACP bridge (`adapters/acp.ts`). Models come from the session, so none are listed and none is the default.
	{ provider: "grok", name: "Grok", login: "none", models: [], defaultModel: "", efforts: [], experimental: true, capabilities: { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
	{ provider: "fake", name: "Scripted agent (tests)", login: "code", models: [{ id: "scripted", name: "Scripted" }], defaultModel: "scripted", efforts: [], capabilities: { noAccount: true, effort: false, steering: true, subagents: true, terminal: true, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
];

/** What a provider can do. Nothing for one the catalog does not know: a control with no capability is hidden. */
export function capabilitiesOf(provider: string | null | undefined): AgentCapabilities {
	if (provider && isModProvider(provider)) return { noAccount: true, effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false };
	return AGENT_CATALOG.find((agent) => agent.provider === provider)?.capabilities ?? { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false };
}

/** The model a turn runs with: the one asked for, else the agent's default. An empty or unknown provider gives `null`. */
export function modelFor(provider: string | null | undefined, model: string | null | undefined): string | null {
	return model || AGENT_CATALOG.find((agent) => agent.provider === provider)?.defaultModel || null;
}

export const AgentAccount = z
	.object({
		id: z.string(),
		provider: BuiltinProvider,
		label: z.string(),
		status: z.enum(["pending", "active", "expired"]),
		/** `login`: signed in through the CLI. `api_key`: a key from the provider's console; there is nothing to sign in. */
		auth: z.enum(["login", "api_key"]),
		/** The account used for this provider's turns. One per provider. */
		isActive: z.boolean(),
		/** Workspaces this account is pinned to. Non-empty: it runs only there, and is never the provider's default. */
		workspaces: z.array(z.object({ id: z.string(), name: z.string(), orgName: z.string() })),
		/** The provider account it is signed in as (its email), as the CLI said at sign-in; null until then and for a key. */
		email: z.string().nullable(),
		lastUsedAt: z.string().nullable(),
		createdAt: z.string(),
		/** Its monthly spend cap in cents; null: none. */
		monthlyCapCents: z.number().int().nullable(),
		/** At the cap: its turns wait (`pause`) or the next account takes over (`fallback`). */
		capAction: z.enum(["pause", "fallback"]),
		/** What it cost this calendar month (UTC), in cents. */
		monthSpentCents: z.number().int(),
		/** At or past its cap this month: its runs are refused ("Over cap"). */
		overCap: z.boolean(),
	})
	.meta({ id: "AgentAccount" });
export type AgentAccount = z.infer<typeof AgentAccount>;

/** One account on an org's Agents page: whose it is, what it spent, and the org's projects it is the default in. */
export const AgentRosterEntry = z
	.object({
		id: z.string(),
		provider: BuiltinProvider,
		label: z.string(),
		status: z.enum(["pending", "active", "expired"]),
		owner: z.object({ userId: z.string(), name: z.string() }),
		/** The owner's account for its agent wherever it is not pinned. */
		isDefault: z.boolean(),
		monthlyCapCents: z.number().int().nullable(),
		monthSpentCents: z.number().int(),
		overCap: z.boolean(),
		/** Projects of this org it is pinned to. */
		projects: z.array(z.object({ id: z.string(), name: z.string() })),
	})
	.meta({ id: "AgentRosterEntry" });
export type AgentRosterEntry = z.infer<typeof AgentRosterEntry>;

/** The org's agents: its people's accounts, and the presets each project uses. */
export const AgentRoster = z
	.object({
		accounts: z.array(AgentRosterEntry),
		/** Crew presets (`workspace_agent`) by provider and model, with the projects using each. */
		presets: z.array(z.object({ name: z.string(), provider: z.string(), model: z.string().nullable(), projects: z.array(z.object({ id: z.string(), name: z.string() })) })),
	})
	.meta({ id: "AgentRoster" });
export type AgentRoster = z.infer<typeof AgentRoster>;

export const AgentAccountWorkspaceParam = z.object({ id: z.string(), ws: z.string() });

/** A new name for an agent account: what settings, the model picker and the usage popover call it. */
export const RenameAgentAccountBody = z.object({ label: z.string().trim().min(1).max(60) }).meta({ id: "RenameAgentAccountBody" });

export const CreateAgentAccountBody = z
	.object({
		/** Accounts are for Yard's own agents: a mod's agent takes its key from the mod's secrets. */
		provider: BuiltinProvider,
		label: z.string().trim().max(60).optional(),
		/** An API key instead of a sign-in, from a client older than the vault. Never returned. */
		apiKey: z.string().trim().min(16).max(400).regex(/^\S+$/, "A key has no spaces").optional(),
		/** The API key sealed in the browser for each vault of the caller's orgs (`GET /v1/me/vaults`, decision 22). */
		sealedApiKey: z.array(SealedSecretCopy).min(1).max(50).optional(),
	})
	.meta({ id: "CreateAgentAccountBody" });

/** Where a sign-in stands. `none` when no attempt is in progress. */
export const AgentLoginState = z
	.object({
		accountId: z.string(),
		phase: z.enum(["none", "starting", "awaiting_code", "awaiting_device", "verifying", "authorized", "error", "expired"]),
		/** Open this to authorise. */
		url: z.string().nullable(),
		/** Device flow: type this on the page at `url`. */
		userCode: z.string().nullable(),
		error: z.string().nullable(),
		/** The runner the sign-in runs on. */
		runner: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
		/** The online runners it could run on instead (a `runnerId` for a new start). */
		runners: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
	})
	.meta({ id: "AgentLoginState" });
export type AgentLoginState = z.infer<typeof AgentLoginState>;

export const StartAgentLoginBody = z
	.object({
		/** Run it on this runner, or fail when it is offline. */
		runnerId: z.string().optional(),
		/** The workspace the sign-in was started from: its runner is preferred when online. Ignored without access. */
		workspaceId: z.string().optional(),
	})
	.meta({ id: "StartAgentLoginBody" });
export const AgentLoginCodeBody = z.object({ code: z.string().trim().min(1).max(500) }).meta({ id: "AgentLoginCodeBody" });
/** `POST /v1/agent-accounts/{id}/login/terminal`: the running sign-in's CLI, to open at `/ws/terminals/{terminalId}`. */
export const AgentLoginTerminal = z.object({ terminalId: z.string() }).meta({ id: "AgentLoginTerminal" });
export type AgentLoginTerminal = z.infer<typeof AgentLoginTerminal>;

/**
 * What a sender asks for, all of it optional: `lib/crew.ts` resolves the rest. `agentId` picks a workspace's agent,
 * `ruleId` one of its rules, `accountId` one of the sender's own accounts (anyone else's is a 404).
 */
export const AgentChoice = z.object({ provider: AgentProvider.optional(), model: z.string().max(80).optional(), effort: z.string().max(20).optional(), accountId: z.string().max(60).optional(), agentId: z.string().max(60).optional(), ruleId: z.string().max(60).optional() });
export type AgentChoice = z.infer<typeof AgentChoice>;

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

const ChatPerson = z.object({ id: z.string(), name: z.string() });

/** Where a chat was started from: someone else's chat, quoted up to and including message `seq`. */
export const ChatFork = z.object({ chatId: z.string(), owner: ChatPerson.nullable(), seq: z.number().int() }).meta({ id: "ChatFork" });

/** One person's chat, as the tabs above the chat list it. */
/**
 * A block's own chat (a prototype, a stat): the block it works for and its name, on the tab `sheetId` (null: the
 * first tab). `blockId` is null for every other chat. A block's chat is not among the workspace's chat tabs.
 */
/** The kinds of scope a chat has (`ChatSummary.scope`). */
/** `workspace` is never sent any more: it stays until the web stops comparing with it. */
export const ChatScopeKind = z.enum(["workspace", "doc", "prototype", "project", "investigation", "canvas"]).meta({ id: "ChatScopeKind" });
export type ChatScopeKind = z.infer<typeof ChatScopeKind>;

const ChatBlockRef = {
	blockId: z.string().nullable(),
	/** Also set, with `blockId` null, on an investigation's chat: the investigation's tab. */
	sheetId: z.string().nullable(),
	blockTitle: z.string().nullable(),
	/** The doc it was started from (its composer); null: no doc. */
	docId: z.string().nullable(),
	/** What the chat is about: it reads that item only. `workspace` chats are context aware wherever the person is. */
	scope: ChatScopeKind,
	/** The item of that scope (project id, block id, canvas or investigation tab, doc id); null for the workspace. */
	scopeId: z.string().nullable(),
};

/** How a block's chat is doing, for the block itself: "Working" with what the agent does right now. */
export const BlockChatState = z
	.object({
		blockId: z.string(),
		/** The tab the block is on; null: the first tab. */
		sheetId: z.string().nullable(),
		chatId: z.string(),
		title: z.string().nullable(),
		status: ChatStatus,
		/** A message waits or a turn runs: the block shows Working, also before `status` says `running`. */
		working: z.boolean(),
		/** What the agent is doing right now ("Reading schema.ts"); null when it does not work. */
		caption: z.string().nullable(),
		/** What the agent asked and waits for an answer to (`status` is `awaiting_input`); empty otherwise. The block shows them and where to answer. */
		questions: z.array(ChatQuestionDto),
	})
	.meta({ id: "BlockChatState" });
export type BlockChatState = z.infer<typeof BlockChatState>;

/** Opens a block's chat, made on the way when the block has none. */
export const OpenBlockChatBody = z
	.object({
		blockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
		/** The tab the block is on; null or absent: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** The block's name, shown as the chat's title. */
		title: z.string().trim().max(200).optional(),
	})
	.meta({ id: "OpenBlockChatBody" });

export const ChatSummary = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		containerId: z.string().nullable(),
		/** Whose chat it is: only they write in it. Null when that person's account is gone. */
		owner: ChatPerson.nullable(),
		/** `child`, `second_opinion`: hangs off `parentChatId`, and is listed under it (`GET /v1/chats/{id}/children`), not among the place's chats. */
		kind: z.enum(["main", "child", "second_opinion"]).optional(),
		parentChatId: z.string().nullable().optional(),
		stepId: z.string().nullable().optional(),
		sourceSeq: z.number().int().nullable().optional(),
		forkedFrom: ChatFork.nullable(),
		...ChatBlockRef,
		/** What the tab is called: the start of its first message (a block's chat: the block's name). Null while nothing was written. */
		title: z.string().nullable(),
		status: ChatStatus,
		/** How many messages it has. */
		messages: z.number().int(),
		lastActivityAt: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "ChatSummary" });
export type ChatSummary = z.infer<typeof ChatSummary>;

/**
 * One chat as "All chats" lists it: the place it belongs to (the workspace, a project, a doc, a prototype or stat, a
 * canvas, an investigation, a goal) with that place's name where the API knows it, and the last thing said in it.
 */
export const ChatOverview = ChatSummary.extend({
	place: z.object({
		kind: z.enum(["workspace", "project", "doc", "prototype", "canvas", "investigation", "goal"]),
		/** The project, doc, block, canvas or goal id; null for the workspace. */
		id: z.string().nullable(),
		/** The place's name: a project's or goal's title, a canvas's name, a block's. Null for a doc (its title lives in the doc). */
		name: z.string().nullable(),
		/** A project's or goal's slug, for its address. */
		slug: z.string().nullable(),
	}),
	/** The last message, clipped: who said it ("Agent" for the agent) and its first line. */
	last: z.object({ who: z.string(), text: z.string() }).nullable(),
}).meta({ id: "ChatOverview" });
export type ChatOverview = z.infer<typeof ChatOverview>;

export const Chat = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		containerId: z.string().nullable(),
		owner: ChatPerson.nullable(),
		/** `child`, `second_opinion`: hangs off `parentChatId`, and is listed under it (`GET /v1/chats/{id}/children`), not among the place's chats. */
		kind: z.enum(["main", "child", "second_opinion"]).optional(),
		parentChatId: z.string().nullable().optional(),
		stepId: z.string().nullable().optional(),
		sourceSeq: z.number().int().nullable().optional(),
		forkedFrom: ChatFork.nullable(),
		...ChatBlockRef,
		status: ChatStatus,
		messages: z.array(ChatMessage),
		/** True when older messages exist. */
		hasMore: z.boolean(),
		queue: z.array(ChatQueueItem),
		live: ChatLive.nullable(),
		/** "Open in terminal" was asked while a turn runs: the terminal session opens once the turn is over. */
		terminalPending: z.boolean().optional(),
		/** Work the agent left running in the box, followed until it ends (ended and stopped ones stay listed until the agent resumes). */
		background: z.array(ChatBackgroundProcess),
	})
	.meta({ id: "Chat" });
export type Chat = z.infer<typeof Chat>;

/** A doc given as context: the whole of it, or only the parts under these headings (each up to the next heading of its level or higher). */
export const ChatContextDoc = z
	.object({
		docId: z.string().regex(/^doc_[0-9a-z]{6,40}$/),
		whole: z.boolean(),
		/** Heading texts, as written; used when `whole` is false. */
		sections: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
	})
	.meta({ id: "ChatContextDoc" });
export type ChatContextDoc = z.infer<typeof ChatContextDoc>;

/**
 * Something of the workspace attached to a message from outside the chat's place: a project, a goal, a repository, or
 * a doc, canvas, block or chat that lives elsewhere. The agent is told of it as a reference (what it is, its state, its
 * address), never as part of the place. A project, goal or repository is looked up in the chat's workspace; anything else
 * is named by its label.
 */
export const ChatContextLink = z
	.object({
		kind: z.enum(["project", "goal", "repo", "doc", "canvas", "block", "prototype", "chat", "research", "monitor", "file"]),
		id: z.string().min(1).max(200),
		label: z.string().trim().max(200),
		/** Where it was found: "Docs", "Projects". */
		from: z.string().trim().max(40).optional(),
	})
	.meta({ id: "ChatContextLink" });
export type ChatContextLink = z.infer<typeof ChatContextLink>;

/** The composer's prototype mode: what is made, how many directions, how finished, and which extra states (`prototypePrefsText`). */
export const PrototypePrefs = z
	.object({
		kind: z.enum(["web", "mobile", "tablet", "dashboard", "desktop", "landing", "email", "slides"]).optional(),
		directions: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
		look: z.enum(["wireframe", "product", "polished"]).optional(),
		also: z.array(z.enum(["empty", "errors", "loading", "dialogs"])).max(4).optional(),
	})
	.meta({ id: "PrototypePrefs" });
export type PrototypePrefs = z.infer<typeof PrototypePrefs>;

/** A doc id, as `ChatContextDoc.docId`. */
const DocRefId = z.string().regex(/^doc_[0-9a-z]{6,40}$/);

/**
 * `POST /v1/workspaces/{ws}/chats`: a new chat, stored with the doc it was started from (a doc's composer). `sheetId`:
 * the document that doc is kept in when it is not the workspace's own (one kept apart): the chat goes with it.
 */
export const CreateChatBody = z
	.object({ docId: DocRefId.optional(), sheetId: z.string().max(40).optional(), title: z.string().trim().max(200).optional() })
	.meta({ id: "CreateChatBody" });
export type CreateChatBody = z.infer<typeof CreateChatBody>;

/** What was linked to a project from its chat since the chat's last message: block ids and repository full names. */
export const ChatAdded = z
	.object({ blockIds: z.array(z.string().max(200)).max(50).default([]), repos: z.array(z.string().max(200)).max(20).default([]) })
	.meta({ id: "ChatAdded" });
export type ChatAdded = z.infer<typeof ChatAdded>;

/**
 * Where the person is when they send a message: the page, the item on it and, on a canvas, the tab. Sent with every
 * message of a workspace chat, so the agent is told the place this message was written in, not the one the chat began in.
 */
export const ChatPlace = z
	.object({
		page: z.enum(["workspace", "docs", "doc", "prototypes", "prototype", "projects", "project", "investigate", "investigation", "canvas", "monitors", "files", "studio", "other"]),
		/** The item the page shows: a doc id, a prototype block id, a project slug. */
		id: z.string().max(200).optional(),
		/** The canvas tab (sheet) on screen; null: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** The name of the canvas tab on screen. */
		tab: z.string().max(200).optional(),
		/** What the person sees the item called. */
		title: z.string().max(300).optional(),
	})
	.meta({ id: "ChatPlace" });
export type ChatPlace = z.infer<typeof ChatPlace>;

/** The most a chat message may hold, in characters. A composer attaches longer pasted text as a file. */
export const CHAT_TEXT_MAX = 20_000;

export const SendChatBody = z
	.object({
		text: z.string().trim().min(1).max(CHAT_TEXT_MAX),
		/** Deprecated: give blocks as `context`. Canvas blocks to use as context; empty or absent means what the sender's default context says (`Preferences.context`). */
		contextBlockIds: z.array(z.string()).max(50).optional(),
		/** The sheet of the workspace canvas that is open: the blocks above are its. Null or absent: the first sheet. Ignored in a project. */
		sheetId: z.string().max(40).nullable().optional(),
		/** Context blocks of any tab, beside `contextBlockIds`: each is read from its own tab's document (one the sender may open). Ignored in a project. */
		blocks: z.array(BlockRef).max(50).optional(),
		/** Paths under the workspace home (`.yard/attachments/…`, `uploads/…`), or `~/workspace/…` paths picked in the explorer. */
		attachments: z.array(z.string().max(1100)).max(100).default([]),
		/** The page the message was written on, when the agent should know: on Quick start it is told the steps and how to do one. */
		place: z.enum(["quick-start"]).optional(),
		/** Monitors of the workspace to give as context without a board block (`flw_…`, `cmon_…`, `menv_…`): each is described to the agent with its linked files that changed. Ignored in a project and in a block's chat. */
		monitorIds: z.array(z.string().max(40)).max(10).optional(),
		/**
		 * Stats to give as context (Insights), by card id (`icrd_…`): the agent gets each one's title, approved query and
		 * last result. The values of columns set to "Only people" are left out by the API, and the answer ends with a line
		 * the API adds that says what was read and what was not. Ignored in a project and in a block's chat.
		 */
		statIds: z.array(z.string().max(64)).max(50).optional(),
		/** Every stat of the workspace the sender may open, instead of `statIds`. */
		allStats: z.boolean().optional(),
		/**
		 * "Draft monitors": the turn drafts monitors for these repositories (directory names under `repos/`) and kinds on
		 * the tab `sheetId` names. The agent gets the fixed instructions with the turn; the chat shows one sentence
		 * ("Draft monitors for atlas: flows, on Dev, tab Monitors.") and the person's optional line (`note`), which replace `text`. Ignored in a project.
		 */
		draftMonitors: z
			.object({ repos: z.array(z.string().regex(/^[A-Za-z0-9._-]{1,100}$/)).min(1).max(20), kinds: z.array(z.enum(["flow", "cron", "environment"])).min(1).max(3), note: z.string().trim().max(500).optional() })
			.optional(),
		/** Where the person is as they send this message (page, item, canvas tab). Told to the agent each time; never stored as the chat's home. */
		location: ChatPlace.optional(),
		/** The doc the message was written in: a chat with no doc yet is stored with it (the first message wins), in the document `sheetId` names when that holds docs. */
		docId: DocRefId.optional(),
		/** Docs given as context: their Markdown, and the blocks they place. Ignored in a project. */
		contextDocs: z.array(ChatContextDoc).max(20).optional(),
		/** Things attached from outside the chat's place, as links: told to the agent as references, in any chat. */
		contextLinks: z.array(ChatContextLink).max(20).optional(),
		/**
		 * Things given as context (a doc, a block of any tab, a canvas, a file, a repository, a monitor, a stat): each is
		 * resolved with everything it depends on into the files the agent reads. The fields above are the older forms of
		 * the same and are read into this list (`entitiesOfBody`).
		 */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		/** Files given as context by their paths under the workspace home: each is the thing it is (a note, a doc, a prototype), resolved the same way. */
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		/** The composer's prototype mode: told to the agent as one line ("For this run: …"). */
		prototypePrefs: PrototypePrefs.optional(),
		/**
		 * A project chat only: the blocks and repositories (full names) linked to the project from the chat since its
		 * last message. The turn names them as newly added, so the agent acts on them.
		 */
		added: ChatAdded.optional(),
		/**
		 * A project chat only: the diff comment threads this message sends to the agent ("Send to <agent>"). Each is
		 * recorded as sent, with the chat and the queued message; threads not of this project are refused.
		 */
		commentThreads: z.array(z.string().max(40)).max(100).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "SendChatBody" });

/**
 * `POST /v1/chats/{id}/continue`: "Summarize and continue" on someone else's chat. The caller's agent summarizes it,
 * on the caller's own account, into a new chat of theirs; `text` is sent there after the summary.
 */
export const ContinueChatBody = z
	.object({
		/** The first message of the new chat, sent after the summary. */
		text: z.string().trim().min(1).max(CHAT_TEXT_MAX).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "ContinueChatBody" });
export type ContinueChatBody = z.infer<typeof ContinueChatBody>;

/** The caller's new chat, started from the summary. */
export const ContinueChatResult = z.object({ chat: Chat }).meta({ id: "ContinueChatResult" });
export type ContinueChatResult = z.infer<typeof ContinueChatResult>;

/**
 * `POST /v1/chats/{id}/terminal`: the chat's agent as its own CLI in a terminal session, at the terminal's size. The
 * agent is the one the chat's CLI session is of unless another is chosen (Claude Code or Codex).
 */
export const OpenChatTerminalBody = z
	.object({
		cols: z.number().int().min(20).max(500).optional(),
		rows: z.number().int().min(5).max(300).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "OpenChatTerminalBody" });
export type OpenChatTerminalBody = z.infer<typeof OpenChatTerminalBody>;

/**
 * The terminal to attach to (`/ws/terminals/{terminalId}`). `pending` (with no terminal yet): a headless turn runs,
 * and the terminal session opens once it is over, carrying the same conversation on (`Chat.terminalPending`).
 */
export const ChatTerminal = z.object({ terminalId: z.string().nullable(), pending: z.boolean().optional() }).meta({ id: "ChatTerminal" });
export type ChatTerminal = z.infer<typeof ChatTerminal>;

/** `PATCH /v1/chats/{id}/queue/{item}`: new words for a message that waits in the queue. It keeps its place. */
export const EditQueuedBody = z.object({ text: z.string().trim().min(1).max(CHAT_TEXT_MAX) }).meta({ id: "EditQueuedBody" });

/** What `chat.delta` carries. */
export type ChatDelta =
	| { chatId: string; turnId: string; kind: "text"; text: string }
	/**
	 * The reply so far, whole: a finished block took the place of the text streamed for it, which differed (a
	 * terminal session streams what its TUI draws: Markdown rendered and wrapped).
	 */
	| { chatId: string; turnId: string; kind: "rewrite"; text: string }
	| { chatId: string; turnId: string; kind: "tool"; activity: ChatActivity }
	| { chatId: string; turnId: string; kind: "subagent"; subagent: ChatSubagent }
	| { chatId: string; turnId: string; kind: "todos"; todos: AgentTodo[] }
	| { chatId: string; turnId: string; kind: "queued"; position: number; reason: QueueReason; cpuPercent: number | null; memPercent: number | null }
	| { chatId: string; turnId: string; kind: "started"; canSteer: boolean }
	/** A message was steered into the turn: the reply so far is a message of its own now, the live one starts again. */
	| { chatId: string; turnId: string; kind: "split" }
	/** The CLI of the chat's terminal session started or finished answering. */
	| { chatId: string; turnId: string; kind: "terminal"; busy: boolean };

/**
 * `agent.limits` on the person's own channel (`user:<id>`): the plan limits of their account changed during a turn of
 * this chat. Never sent to the workspace: only the account's owner sees them.
 */
export type ChatLimitsEvent = { chatId: string; limits: AgentLimits };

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

/** One block of a closed project's document, as its page lists it. */
export const ArchivedBlock = z
	.object({
		id: z.string(),
		/** The block's type: `note`, `link`, `code`, `repo`, `flow`, … */
		type: z.string(),
		title: z.string(),
		/** A link's address, an excerpt's path, a file's path; null when the title says it all. */
		detail: z.string().nullable(),
	})
	.meta({ id: "ArchivedBlock" });
export type ArchivedBlock = z.infer<typeof ArchivedBlock>;

/** What a closed project keeps in the workspace's archive, to read: its spec and the blocks of its document. */
export const ContainerArchive = z
	.object({
		/** spec.md as it was when the project was closed; null when the archive holds none. */
		spec: z.string().nullable(),
		/** The top-level blocks of its document: its context, and what it made. */
		blocks: z.array(ArchivedBlock),
		/** When the archived copy was written; null when only spec.md could be read. */
		savedAt: z.string().nullable(),
	})
	.meta({ id: "ContainerArchive" });
export type ContainerArchive = z.infer<typeof ContainerArchive>;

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
/**
 * Attaches a file to a project. The bytes are uploaded first, as a chat attachment is: `POST /v1/workspaces/{ws}/uploads`
 * with `container` (the project's directory name) and `purpose: "attachments"`, then the ticket's `path` comes here.
 */
export const AttachContainerFileBody = z
	.object({
		/** The uploaded file, under the project's directory: `.yard/attachments/<file>` or `uploads/<file>`. */
		path: z.string().regex(/^(?:\.yard\/attachments|uploads)\/(?!\.{1,2}$)[^/\\\0]{1,255}$/),
		/** The name to show; the file's own name when absent. */
		name: z.string().trim().min(1).max(200).optional(),
	})
	.meta({ id: "AttachContainerFileBody" });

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
/** The worktrees of a project in the order they deploy: `slug` as `Container.repos[].slug`. */
export const ContainerRepoOrderBody = z.object({ repos: z.array(z.string().max(120)).min(1).max(30) }).meta({ id: "ContainerRepoOrderBody" });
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
export const UpdateFollowUpBody = z.object({ autoRebase: z.boolean() }).meta({ id: "UpdateFollowUpBody" });
export const UpdateAttachmentBody = z.object({ keptAs: AttachmentKeptAs.optional(), pinnedRef: z.string().regex(/^[0-9a-f]{7,64}$/).nullable().optional() }).meta({ id: "UpdateAttachmentBody" });
/** Copies the origin again. Local edits are kept (`local_edits`) unless `force`: that is what discards them. */
export const RefreshAttachmentBody = z.object({ force: z.boolean().optional() }).meta({ id: "RefreshAttachmentBody" });
/** "Since then": what happened to each attachment with an origin since it was last copied. Null fields while the runner is away. */
export const AttachmentSince = z
	.object({
		id: z.string(),
		/** The origin differs from the copy's version. */
		changed: z.boolean(),
		/** The copy differs from what was copied. */
		localEdits: z.boolean(),
		originMissing: z.boolean(),
	})
	.meta({ id: "AttachmentSince" });
export const AttachmentsSince = z.object({ since: z.array(AttachmentSince), runnerOnline: z.boolean() }).meta({ id: "AttachmentsSince" });
export type AttachmentsSince = z.infer<typeof AttachmentsSince>;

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
/** Push to main: `confirm` is the person's yes when the workspace asks before merging to main. */
export const PushDirectBody = z.object({ confirm: z.boolean().default(false) }).meta({ id: "PushDirectBody" });

/** A checkout the project lists under `unmanagedWorktrees`, by its `path`. */
export const UnmanagedWorktreeBody = z.object({ path: z.string().min(1).max(500) }).meta({ id: "UnmanagedWorktreeBody" });

/** The new name of a project worktree's branch (`git branch -m`), before it is pushed. */
export const RenameWorktreeBranchBody = z.object({ branch: z.string().min(1).max(250) }).meta({ id: "RenameWorktreeBranchBody" });

/** Removes a project worktree's checkout, its branch kept; `force` also when it has uncommitted files, which are lost. */
export const RemoveWorktreeBody = z.object({ force: z.boolean().optional() }).meta({ id: "RemoveWorktreeBody" });

/** What removing an unmanaged checkout would leave behind, asked before it is removed. */
export const UnmanagedWorktreeCheck = z
	.object({
		path: z.string(),
		repo: z.string(),
		branch: z.string().nullable().describe("The checkout's branch, kept when it is removed; null when detached."),
		base: z.string().nullable().describe("The project's branch in that repository; null when the project has no checkout of it."),
		ahead: z.number().int().nullable().describe("Commits on `branch` that `base` has not; null when either is unknown."),
		dirty: z.boolean().describe("It has uncommitted or untracked files: removing it loses them."),
	})
	.meta({ id: "UnmanagedWorktreeCheck" });
export type UnmanagedWorktreeCheck = z.infer<typeof UnmanagedWorktreeCheck>;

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

// ---- notifications -------------------------------------------------------------------

export const Notification = z
	.object({
		id: z.string(),
		kind: z.enum(["needs_input", "done", "error", "monitor"]),
		title: z.string(),
		body: z.string(),
		/** Path in the web app to open. */
		href: z.string(),
		readAt: z.string().nullable(),
		/** When what it asked for was done (by anyone, anywhere): it is read and shown as handled. */
		settledAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "Notification" });
export type Notification = z.infer<typeof Notification>;

/**
 * An agent's edit to a doc: `before` replaced with `after` (`before` empty: added at the end, after the batch's previous
 * edit). `direct`: applied when it was made (state `applied`); `proposed`: applied on Accept. Undo puts either back.
 */
export const DocEdit = z
	.object({
		id: z.string(),
		docId: z.string(),
		chatId: z.string(),
		/** The agent reply of the turn that made it, once saved: the card is drawn under it. */
		chatMessageId: z.string().nullable(),
		/** Edits of one turn to one doc; `position` is their order. */
		batchId: z.string(),
		position: z.number().int(),
		mode: z.enum(["direct", "proposed"]),
		/** The agent provider that made it. */
		agent: z.string().nullable(),
		/** Whose turn it was. */
		userId: z.string().nullable(),
		userName: z.string().nullable(),
		before: z.string(),
		after: z.string(),
		state: z.enum(["proposed", "accepted", "applied", "undone"]),
		createdAt: z.string(),
	})
	.meta({ id: "DocEdit" });
export type DocEdit = z.infer<typeof DocEdit>;
export const DocEditList = z.object({ edits: z.array(DocEdit) }).meta({ id: "DocEditList" });
