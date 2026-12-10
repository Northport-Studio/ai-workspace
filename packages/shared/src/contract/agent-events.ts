import { z } from "zod";
import { SealedBundle } from "../protocol/vault.ts";

/** The agents Yard runs itself, each with an adapter of its own in the runner. */
export const BuiltinProvider = z.enum(["claude", "codex", "cursor", "grok", "fake"]);
export type BuiltinProvider = z.infer<typeof BuiltinProvider>;
/** An agent a mod adds (`agents` in its `mod.json`): `mod:<mod>.<name>`. */
export const MOD_PROVIDER = /^mod:[a-z][a-z0-9-]{1,39}\.[a-z][a-z0-9-]{0,39}$/;
export type ModProvider = `mod:${string}.${string}`;
/** Who runs a turn: a built-in agent, or one a mod adds. Stored as text, so a mod's needs no migration. */
export const AgentProvider = z.union([BuiltinProvider, z.templateLiteral(["mod:", z.string(), ".", z.string()]).refine((value) => MOD_PROVIDER.test(value), "an agent: claude, codex, cursor, grok, or mod:<mod>.<name>")]);
export type AgentProvider = z.infer<typeof AgentProvider>;
/** Whether a provider is one a mod adds. */
export const isModProvider = (provider: string | null | undefined): provider is ModProvider => !!provider && MOD_PROVIDER.test(provider);
/** The provider id of a mod's agent. */
export const modProvider = (mod: string, name: string): ModProvider => `mod:${mod}.${name}`;
/** The mod and the agent's name in it, from `mod:<mod>.<name>`. */
export function modProviderParts(provider: string): { mod: string; name: string } | null {
	if (!MOD_PROVIDER.test(provider)) return null;
	const rest = provider.slice(4);
	const dot = rest.indexOf(".");
	return { mod: rest.slice(0, dot), name: rest.slice(dot + 1) };
}

export const AgentTodo = z.object({ text: z.string(), status: z.enum(["pending", "in_progress", "completed"]) });
export type AgentTodo = z.infer<typeof AgentTodo>;

/**
 * One plan-limit window of an agent account, as the CLI reported it during a turn: Claude Code's 5-hour and weekly
 * windows. `usedPercent` is 0–100; `resetsAt` ISO. Accounts on an API key report none.
 */
export const AgentLimitWindow = z
	.object({
		kind: z.string(),
		usedPercent: z.number().nullable(),
		resetsAt: z.string().nullable(),
		status: z.enum(["allowed", "warning", "rejected"]).optional(),
	})
	.meta({ id: "AgentLimitWindow" });
export type AgentLimitWindow = z.infer<typeof AgentLimitWindow>;

export const ToolKind = z.enum(["read", "edit", "run", "search", "other"]);
export type ToolKind = z.infer<typeof ToolKind>;

export const SubagentStatus = z.enum(["running", "completed", "failed", "stopped"]);
export type SubagentStatus = z.infer<typeof SubagentStatus>;

/**
 * A subagent as the CLI reports it. `id` is the tool call that launched it (Claude Code's `Agent` call), `taskId` the
 * CLI's own id for it, which stopping it needs. `lastStep`: what it is doing now; `summary`: what it ended with.
 */
export const SubagentFields = z.object({
	id: z.string(),
	taskId: z.string().optional(),
	description: z.string(),
	agentType: z.string().optional(),
	background: z.boolean().optional(),
	status: SubagentStatus,
	prompt: z.string().optional(),
	lastStep: z.string().optional(),
	summary: z.string().optional(),
	toolUses: z.number().int().optional(),
	durationMs: z.number().optional(),
});
export type SubagentFields = z.infer<typeof SubagentFields>;

/**
 * A process an agent turn left running in its box when the CLI exited, or a background shell the CLI itself keeps
 * (Claude Code's `run_in_background`). `id` is `<turnId>:<pid>`, so a reused pid is never taken for another process,
 * or `<turnId>:task:<taskId>` for a CLI's shell (its `pid` is then 0). `startedAt` and `endedAt` are ISO times.
 * Nothing says how it exited: it is not the runner's child, so its exit code is not known. `ports`: the TCP ports it
 * (or a process below it) listens on. Such a process is a server (a dev server, an API): it serves until someone stops
 * it, so nothing waits for it to end (`waitsOn`).
 */
export const BackgroundProcess = z
	.object({
		id: z.string(),
		pid: z.number().int(),
		command: z.string(),
		startedAt: z.string(),
		state: z.enum(["running", "exited", "stopped"]),
		endedAt: z.string().optional(),
		/** Who stopped it, when a person did: their name; "Yard" when it was stopped with its project's work. */
		stoppedBy: z.string().optional(),
		ports: z.array(z.number().int()).optional(),
	})
	.meta({ id: "BackgroundProcess" });
export type BackgroundProcess = z.infer<typeof BackgroundProcess>;

/** Work the agent is waiting on: it is still running and is not a server (one that listens on a port never ends by itself). */
export const waitsOn = (p: Pick<BackgroundProcess, "state" | "ports">): boolean => p.state === "running" && !p.ports?.length;

/** How many characters of a tool call's input, and of its result, are kept to show in the chat. */
export const TOOL_TEXT_MAX = 4000;

/**
 * What an agent turn emits, whatever CLI produced it. Each adapter on the
 * runner turns its CLI's own output into these.
 */
/** A model an agent CLI offers the signed-in account (`codex debug models`): its id, its name, and the efforts it takes. */
export const AgentModelInfo = z.object({ id: z.string().max(200), name: z.string().max(200), efforts: z.array(z.string().max(40)).max(20).optional() });
export type AgentModelInfo = z.infer<typeof AgentModelInfo>;

export const AgentEvent = z.discriminatedUnion("type", [
	/** The CLI's own session id, kept so the next turn can resume the conversation, and the model it runs when it says. */
	z.object({ type: z.literal("session"), id: z.string(), model: z.string().optional() }),
	/** The models the CLI offers the turn's account, read after the turn when the API asked (`discoverModels`). */
	z.object({ type: z.literal("models"), models: z.array(AgentModelInfo).max(100) }),
	/**
	 * A piece of the reply as it is being written. `parent` on this, `message` and `tool`: the id of the tool call that
	 * launched the subagent which wrote it; absent for the main agent.
	 */
	z.object({ type: z.literal("text.delta"), text: z.string(), parent: z.string().optional() }),
	/** A finished block of the reply. */
	z.object({ type: z.literal("message"), text: z.string(), parent: z.string().optional() }),
	/** `input` (at the start) and `output` (at the end) are what the agent sent and got back, clipped to `TOOL_TEXT_MAX`. */
	z.object({ type: z.literal("tool"), id: z.string(), phase: z.enum(["start", "end"]), kind: ToolKind, label: z.string(), detail: z.string().optional(), ok: z.boolean().optional(), input: z.string().optional(), output: z.string().optional(), parent: z.string().optional() }),
	/** A subagent the agent handed work to, whole each time something about it changes. */
	z.object({ type: z.literal("subagent"), ...SubagentFields.shape }),
	/** The agent's current plan: the whole list each time it changes. */
	z.object({ type: z.literal("todos"), items: z.array(AgentTodo) }),
	/**
	 * Tokens of one turn. `inputTokens` are the uncached ones; tokens read from and written to the provider's prompt
	 * cache are counted apart (Claude reports them apart; Codex counts cached ones inside its input, so they are
	 * taken out).
	 */
	z.object({ type: z.literal("usage"), inputTokens: z.number().optional(), outputTokens: z.number().optional(), cacheReadTokens: z.number().optional(), cacheWriteTokens: z.number().optional(), costUsd: z.number().optional(), contextTokens: z.number().optional(), contextWindow: z.number().optional() }),
	/** The account's plan-limit windows (`five_hour`, `weekly`, `weekly_opus`, …), each time the CLI reports them. */
	z.object({ type: z.literal("limits"), windows: z.array(AgentLimitWindow) }),
	/**
	 * The turn is waiting in the runner's queue: for a free slot (`concurrency`), or for the machine's load to come down
	 * (`load`, with the CPU and memory it is at). Repeated when its place or its reason changes.
	 */
	z.object({ type: z.literal("queued"), position: z.number().int(), reason: z.enum(["concurrency", "load"]).optional(), cpuPercent: z.number().nullable().optional(), memPercent: z.number().nullable().optional() }),
	z.object({ type: z.literal("started") }),
	/**
	 * `auth` marks failures caused by the agent account (expired sign-in, no subscription). `usageLimit`: the account ran
	 * out of AI usage, until `resetsAt` (ISO) when the provider said.
	 */
	z.object({ type: z.literal("error"), message: z.string(), auth: z.boolean().optional(), usageLimit: z.boolean().optional(), resetsAt: z.string().optional() }),
	/** The agent account's credential files changed during the turn (tokens were refreshed). Base64 tar.gz. */
	z.object({ type: z.literal("credentials"), bundle: z.string() }),
	/**
	 * The answer to a `user_message` sent into the turn (by its `id`). `ok:false`: it was not delivered (the turn had
	 * ended, stdin was closed, or the CLI cannot take messages while it works).
	 */
	z.object({ type: z.literal("steered"), id: z.string(), ok: z.boolean() }),
	/**
	 * Background shells the CLI keeps while its turn stays open (Claude Code's `run_in_background`), the whole list
	 * each time it changes. `idle`: the main agent has finished its reply and only these are still at work.
	 */
	z.object({ type: z.literal("background"), processes: z.array(BackgroundProcess), idle: z.boolean() }),
	/**
	 * A remote session's turn (`session` in its params): the folder it works in on that computer, as the box sees it,
	 * and the repositories it holds. Sent once the folder is ready, before the CLI starts. Runners from 0.62.0.
	 */
	z.object({ type: z.literal("folder"), path: z.string().max(1000), repos: z.array(z.string().max(100)).max(20) }),
	/** Before the turn started, processes left in the box by earlier sessions were stopped: every one of them. */
	z.object({ type: z.literal("cleanup"), stopped: z.array(z.object({ command: z.string() })) }),
	/** `background`: processes the turn started that were still running when the CLI exited. */
	z.object({ type: z.literal("done"), code: z.number().int(), cancelled: z.boolean().optional(), background: z.array(BackgroundProcess).optional() }),
	/**
	 * A terminal session (`agent.terminal`): the person typed a prompt into the CLI itself, as its transcript records it.
	 * `uuid` is the transcript entry's, so the same prompt is never posted twice.
	 */
	z.object({ type: z.literal("terminal_input"), text: z.string(), uuid: z.string() }),
	/** A terminal session: the agent finished answering (its transcript says the turn ended). The session stays open. */
	z.object({ type: z.literal("turn_end") }),
]);
export type AgentEvent = z.infer<typeof AgentEvent>;

/** What the API sends into a running turn. */
export const AgentTurnInput = z.discriminatedUnion("type", [
	z.object({ type: z.literal("cancel") }),
	/** Stops one subagent (by the id of the tool call that launched it), or one background shell (`task:<taskId>`); the turn goes on. */
	z.object({ type: z.literal("stop_task"), id: z.string() }),
	/** A message for the agent to read at its next step, without stopping the turn. Answered by a `steered` event. */
	z.object({ type: z.literal("user_message"), id: z.string(), text: z.string() }),
]);

/** What the API sends into an agent terminal session (`agent.terminal`). */
export const AgentTerminalInput = z.discriminatedUnion("type", [
	/** A chat message, typed into the CLI as one paste and sent. */
	z.object({ type: z.literal("user_message"), text: z.string().max(200_000) }),
	/** Ends the session (the CLI is hung up on). */
	z.object({ type: z.literal("close") }),
	/** Stop: the CLI is interrupted (Esc) and the session goes on. Runners from 0.36.0. */
	z.object({ type: z.literal("interrupt") }),
	z.object({ type: z.literal("input"), data: z.string() }),
	z.object({ type: z.literal("resize"), cols: z.number().int(), rows: z.number().int() }),
]);
export type AgentTerminalInput = z.infer<typeof AgentTerminalInput>;

/** What a login stream emits. */
export const AgentLoginEvent = z.discriminatedUnion("type", [
	/** Open this URL to authorise. Claude and Cursor then show a code to paste back. */
	z.object({ type: z.literal("url"), url: z.string() }),
	/** Device flow (Codex): enter this code on the page at `url`. */
	z.object({ type: z.literal("device"), url: z.string(), userCode: z.string() }),
	z.object({ type: z.literal("verifying") }),
	/**
	 * Signed in. `bundle` is the credential directory as a base64 tar.gz; `models`, what the CLI offers the account
	 * (Codex), when it could say. `bundle` is empty when the runner sealed it to the vaults the API named (`sealed`,
	 * decision 22).
	 */
	z.object({
		type: z.literal("authorized"),
		bundle: z.string(),
		sealed: SealedBundle.optional(),
		models: z.array(AgentModelInfo).max(100).optional(),
		/** Who it signed in as at the provider, when the CLI's files say: the email, and the provider's id for the person. */
		identity: z.object({ email: z.string().max(200).nullable(), accountId: z.string().min(1).max(200) }).optional(),
	}),
	z.object({ type: z.literal("error"), message: z.string() }),
]);
export type AgentLoginEvent = z.infer<typeof AgentLoginEvent>;

export const AgentLoginInput = z.discriminatedUnion("type", [
	/** The code the provider showed after authorising. */
	z.object({ type: z.literal("code"), code: z.string().min(1).max(500) }),
	z.object({ type: z.literal("cancel") }),
]);
