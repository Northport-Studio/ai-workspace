import { type AgentEvent, type BackgroundProcess, type SubagentFields, TOOL_TEXT_MAX, type ToolKind, type AgentModelInfo } from "@yard/shared/contract";
import type { ScreenBlock, ScreenRow } from "./screen.ts";

export interface TurnRequest {
	model?: string;
	effort?: string;
	/** The CLI's session id from the previous turn. */
	resume?: string;
	/** Where the agent's credential directory is, as seen inside the box. Null when none was provided. */
	credsDir: string | null;
	/** The person's API key for this provider, when their account is a key rather than a sign-in. */
	apiKey?: string;
	/** Directory holding the runner's helper scripts, as seen inside the box. */
	toolsDir: string;
	/** False: no tools at all, for a one-shot question (naming a project). */
	tools?: boolean;
	/** The workspace keeps its pages in the project: claude.ai's Artifacts and Claude Docs are not offered to the agent. */
	claudeAiToolsOff?: boolean;
	/** A project's `.yard/scratch/`, as seen inside the box: where a CLI with a temp-directory setting keeps its scratchpad. None outside a project. */
	scratchDir?: string;
}

/**
 * One agent CLI. The prompt is always written to the process's stdin; the
 * adapter says how to start it and how to read what it prints.
 *
 * An adapter with `stdin` keeps stdin open through the turn: it writes what
 * `stdin` returns first, can send `stopTask` lines while the turn runs, and
 * closes stdin once `closesInputWhen` holds after a line. Without it, the
 * prompt is written as it is and stdin is closed at once.
 */
export interface AgentAdapter {
	argv(request: TurnRequest): string[];
	env(request: TurnRequest): Record<string, string>;
	/** The first thing to write to stdin, which then stays open. */
	stdin?(prompt: string): string;
	/** The line that stops one subagent (by the CLI's task id). Absent: subagents cannot be stopped one by one. */
	stopTask?(taskId: string, requestId: string): string;
	/**
	 * A further user message for the CLI to read at its next step, as one line. `uuid` names it, so the parser can tell
	 * when the CLI is done with it (`inputsPending`). Absent: the CLI takes no messages after the prompt.
	 */
	userMessage?(text: string, uuid: string): string;
	/** True once the CLI has nothing more to read from stdin, so it can finish. */
	closesInputWhen?(state: ParseState): boolean;
	/** Turns one line of the CLI's stdout into events. Must never throw on unexpected input. */
	parse(line: string, state: ParseState): AgentEvent[];
	/** True when stderr or an error message means "the account needs signing in again". */
	isAuthError(text: string): boolean;
	/** The account ran out of AI usage (`usageLimit`): null when the text says something else. */
	usageLimit(text: string): UsageLimit | null;
	/**
	 * For a CLI whose output does not name the model it ran (Codex): a command run in the box after the turn, with the
	 * turn's environment, whose output `modelOf` reads the model from. Null when the session id cannot be asked about.
	 */
	modelQuery?(sessionId: string): string[] | null;
	modelOf?(stdout: string): string | null;
	/**
	 * For a CLI whose stream does not say how full its context is (Codex): a command run in the box after the turn, like
	 * `modelQuery`, whose output `contextOf` reads it from.
	 */
	contextQuery?(sessionId: string): string[] | null;
	contextOf?(stdout: string): { contextTokens: number; contextWindow?: number } | null;
	/** The models the CLI offers the signed-in account: a command run with the account's credentials, and its parser. */
	models?: { argv: string[]; parse(stdout: string): AgentModelInfo[] };
	/** The folders of its config dir the CLI keeps its transcripts in: kept per chat (`TurnCredentials.linkSessions`) so a session can be resumed. */
	transcriptDirs?: string[];
	/**
	 * The CLI's own interactive TUI, for a terminal session (`agent.terminal`), resuming `request.resume` when set.
	 * Absent: the CLI has no terminal sessions.
	 */
	interactiveArgv?(request: TurnRequest): string[];
	/**
	 * Run in the box before a terminal session's CLI starts, with its config dir and the working directory (as the box
	 * sees them) appended: writes the settings that answer the CLI's first-run screens
	 * (`__fixtures__/interactive-first-run.txt`), so nothing has to be typed into them blindly.
	 */
	firstRun?: string[];
	/** `firstRun` also runs before every headless turn, because it writes settings a turn needs too (Claude Code's hooks). */
	firstRunEveryTurn?: boolean;
	/**
	 * Where a session's transcript is, under the chat's transcript folder (`linkSessions`): a glob of the session files,
	 * and a pattern whose one group is the session id in a file's name.
	 */
	transcriptFiles?: { glob: string; id: RegExp };
	/** One line of a session's transcript as events (`terminal_input`, the reply, tools, `turn_end`). Must never throw. */
	transcript?(line: string, state: ParseState): AgentEvent[];
	/**
	 * The block of the reply a terminal session's TUI is writing, read from its screen (`ScreenReply`), so the chat
	 * gets the text before the transcript has the block whole. Null when the screen shows none. Absent: the reply
	 * arrives a block at a time.
	 */
	screenReply?(screen: ScreenRow[]): ScreenBlock | null;
	/** True when the CLI's output says the session asked for with `resume` does not exist (a new runner, a wiped box). */
	sessionMissing?(text: string): boolean;
}

/** An account out of AI usage, until `resetsAt` (ISO) when the provider said. */
export interface UsageLimit {
	resetsAt?: string;
}

/**
 * How the CLIs say an account is out of usage, as far as they say it in words: Claude Code ("Claude AI usage limit
 * reached|1760000000", "5-hour limit reached ∙ resets 3pm", "You've hit your limit · resets 7pm"), Codex ("You've hit
 * your usage limit… try again in 2 hours 5 minutes", `usage_limit_reached`), Cursor ("You've hit your usage limit"),
 * and an API key whose credit ran out. A rate limit (`rate_limit_error`, 429) passes in seconds and is not one.
 */
const USAGE_LIMIT = /usage limit|usage_limit_reached|(hour|weekly|daily|opus|session) limit reached|you'?ve (hit|reached) your (usage )?limit|credit balance is too low|insufficient_quota|quota exceeded/i;

export function usageLimitOf(text: string, now = Date.now()): UsageLimit | null {
	if (!USAGE_LIMIT.test(text)) return null;
	// Claude Code's older form ends with the reset time as Unix seconds.
	const epoch = text.match(/limit reached\|(\d{10})\b/i);
	if (epoch) return { resetsAt: new Date(Number(epoch[1]) * 1000).toISOString() };
	const after = text.match(/try again in ((?:\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?)[\s,and]*)+)/i);
	if (after) {
		const unit: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 };
		let ms = 0;
		for (const [, n, u] of after[1]!.matchAll(/(\d+)\s*([dhms])/gi)) ms += Number(n) * unit[u!.toLowerCase()]!;
		if (ms > 0) return { resetsAt: new Date(now + ms).toISOString() };
	}
	return {};
}

/** Scratch space an adapter keeps between lines of one turn. */
export interface ParseState {
	/** Tool call id → what was announced at its start, to label its end. */
	tools: Map<string, { kind: ToolKind; label: string; parent?: string }>;
	/** Whether text deltas were streamed for the current message (so the full message is not emitted twice). */
	streamed: boolean;
	sawResult: boolean;
	/** The last line was the end of one of the main agent's turns. */
	atResult: boolean;
	/** Subagents by the id of the tool call that launched them. */
	subagents: Map<string, SubagentFields>;
	/** The CLI's task id → the launching tool call's id. */
	taskToTool: Map<string, string>;
	/** Tool call id → the tool call (a subagent's) it was made in, to file a subagent's subagents under the top-level one. */
	parentOf: Map<string, string>;
	/** Subagents the CLI says still run in the background. */
	backgroundRunning: number;
	/** User messages written into the turn that the CLI has not finished answering yet. */
	inputsPending: number;
	/**
	 * Background shells the CLI keeps (Claude Code's `run_in_background` Bash calls), by the CLI's task id, ended ones
	 * included. Their `id` is `task:<taskId>`; the turn puts its own id in front.
	 */
	backgroundShells: Map<string, BackgroundProcess>;
	/** The main agent has finished its reply and has not started another: only background work goes on. */
	mainIdle: boolean;
	/**
	 * Transcripts (Claude): the main agent's last line ended its answer (`stop_reason: "end_turn"`), so the turn's end
	 * was told already. The CLI's own `turn_duration` then adds nothing; it may come much later, or not at all while
	 * background work it started still runs.
	 */
	answered: boolean;
	/** Transcripts: the messages whose usage was counted (one message is written as one line per content block). */
	usageSeen: Set<string>;
	/** Transcripts (Codex): the turn's usage as last recorded, told when the turn completes. */
	turnUsage: Extract<AgentEvent, { type: "usage" }> | null;
	/** The context the main agent's latest model call read, as its CLI reported it, and the model of that call. */
	contextTokens?: number;
	contextModel?: string;
	/** ACP: the reply written since the last finished block. */
	pendingText?: string;
}

export const newParseState = (): ParseState => ({ tools: new Map(), streamed: false, sawResult: false, atResult: false, subagents: new Map(), taskToTool: new Map(), parentOf: new Map(), backgroundRunning: 0, inputsPending: 0, backgroundShells: new Map(), mainIdle: false, answered: false, usageSeen: new Set(), turnUsage: null });

export function safeJson(line: string): Record<string, unknown> | null {
	const trimmed = line.trim();
	if (!trimmed.startsWith("{")) return null;
	try {
		const value = JSON.parse(trimmed);
		return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

const clip = (text: string): string | undefined => (!text ? undefined : text.length > TOOL_TEXT_MAX ? `${text.slice(0, TOOL_TEXT_MAX - 1)}…` : text);

/** A tool call's input as the agent sent it, for the chat to show when a step is opened. */
export function toolInput(input: unknown): string | undefined {
	if (input === undefined || input === null) return undefined;
	try {
		return clip(typeof input === "string" ? input : JSON.stringify(input, null, 2));
	} catch {
		return undefined;
	}
}

/** What a tool call gave back: text as it is, text blocks joined, anything else as JSON. */
export function toolOutput(result: unknown): string | undefined {
	if (result === undefined || result === null) return undefined;
	if (typeof result === "string") return clip(result);
	if (Array.isArray(result)) {
		const parts = result.map((block: { type?: string; text?: unknown }) => (block?.type === "text" && typeof block.text === "string" ? block.text : block?.type === "image" ? "[image]" : ""));
		if (parts.some(Boolean)) return clip(parts.filter(Boolean).join("\n"));
	}
	const content = (result as { content?: unknown }).content;
	return typeof content === "string" ? clip(content) : toolInput(result);
}

const short = (text: string, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const base = (path: unknown) => (typeof path === "string" ? (path.split("/").pop() ?? path) : "");

/**
 * The files a `yard edit` command names (`docker/box/yard-edit.ts`), or null for any other command. A command Codex
 * wraps as `bash -lc '…'` is read inside the quotes.
 */
export function yardEditFiles(command: string): string[] | null {
	const inner = /^\s*(?:ba)?sh\s+-l?c\s+'([\s\S]*)'\s*$/.exec(command)?.[1] ?? command;
	if (!/^\s*(?:cd\s+\S+\s*&&\s*)?yard\s+edit\b/.test(inner)) return null;
	const files = [...inner.matchAll(/^<<<<edit\s+(?:--all\s+)?(.+?)\s*$/gm)].map((m) => m[1]!);
	return [...new Set(files)];
}

/** A human label for a tool call, shared by the adapters whose tools look alike. */
export function describeTool(name: string, input: Record<string, unknown> | undefined): { kind: ToolKind; label: string; detail?: string } {
	const i = input ?? {};
	const n = name.toLowerCase();
	if (n === "read" || n === "notebookread") return { kind: "read", label: `Read ${base(i.file_path ?? i.path)}`, detail: String(i.file_path ?? i.path ?? "") };
	if (n === "write") return { kind: "edit", label: `Wrote ${base(i.file_path ?? i.path)}`, detail: String(i.file_path ?? i.path ?? "") };
	if (n === "edit" || n === "multiedit" || n === "notebookedit" || n === "apply_patch") return { kind: "edit", label: `Edited ${base(i.file_path ?? i.path)}`, detail: String(i.file_path ?? i.path ?? "") };
	const edited = n === "bash" || n === "shell" || n === "command_execution" ? yardEditFiles(String(i.command ?? i.cmd ?? "")) : null;
	if (edited) return { kind: "edit", label: edited.length === 1 ? `Edited ${base(edited[0])}` : `Edited ${edited.length} files`, detail: edited[0] ?? "" };
	if (n === "bash" || n === "shell" || n === "command_execution") return { kind: "run", label: `Ran ${short(String(i.command ?? i.cmd ?? ""), 60)}`, detail: String(i.command ?? i.cmd ?? "") };
	if (n === "grep" || n === "glob" || n === "websearch" || n === "search") return { kind: "search", label: `Searched ${short(String(i.pattern ?? i.query ?? ""), 50)}` };
	if (n === "todowrite" || n === "update_plan") return { kind: "other", label: "Updated the plan" };
	if (n === "webfetch") return { kind: "read", label: `Fetched ${short(String(i.url ?? ""), 60)}` };
	if (n === "task" || n === "agent") return { kind: "other", label: `Delegated: ${short(String(i.description ?? ""), 60)}` };
	return { kind: "other", label: name };
}
