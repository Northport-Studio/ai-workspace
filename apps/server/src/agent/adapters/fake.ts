import { join } from "node:path";
import { type AgentAdapter, usageLimitOf } from "../adapter.ts";
import { claude } from "./claude.ts";

/**
 * A scripted stand-in that speaks Claude Code's stream format, for tests and
 * demos without an agent account. Only offered when the runner is started
 * with RUNNER_ENABLE_FAKE_AGENT=1.
 */
export const fake: AgentAdapter = {
	argv: (request) => ["bun", join(request.toolsDir, "fake-agent.ts"), "--input-format", "stream-json", ...(request.resume ? ["--resume", request.resume] : [])],
	env(request) {
		const env: Record<string, string> = {};
		// It keeps its transcripts where Claude Code does.
		if (request.credsDir) Object.assign(env, { FAKE_AGENT_CREDS: request.credsDir, CLAUDE_CONFIG_DIR: request.credsDir });
		return env;
	},
	stdin: claude.stdin,
	stopTask: claude.stopTask,
	userMessage: claude.userMessage,
	closesInputWhen: claude.closesInputWhen,
	parse: claude.parse,
	isAuthError: (text) => /fake-agent: not signed in/.test(text),
	usageLimit: (text) => usageLimitOf(text),
	transcriptDirs: claude.transcriptDirs,
	sessionMissing: claude.sessionMissing,
	// Its TUI stand-in keeps a transcript as Claude Code does (`fake-agent.ts --interactive`).
	interactiveArgv: (request) => ["bun", join(request.toolsDir, "fake-agent.ts"), "--interactive", ...(request.resume ? ["--resume", request.resume] : [])],
	firstRun: claude.firstRun,
	transcriptFiles: { glob: "projects/*/*.jsonl", id: /^(.+)\.jsonl$/ },
	transcript: claude.transcript,
	// It draws its reply as Claude Code's TUI does.
	screenReply: claude.screenReply,
};
