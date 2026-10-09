import { join } from "node:path";
import { type AgentAdapter, usageLimitOf } from "../adapter.ts";
import { claudeMcpConfig } from "../mcp.ts";
import { claude } from "./claude.ts";

/**
 * A scripted stand-in that speaks Claude Code's stream format, for tests and
 * demos without an agent account. Only offered when the runner is started
 * with RUNNER_ENABLE_FAKE_AGENT=1.
 */
export const fake: AgentAdapter = {
	// MCP servers as Claude Code takes them, so a test sees what a real turn would get.
	argv: (request) => ["bun", join(request.toolsDir, "fake-agent.ts"), ...(request.mcp?.length ? ["--mcp-config", claudeMcpConfig(request.mcp)] : []), "--input-format", "stream-json"],
	env(request) {
		const env: Record<string, string> = {};
		if (request.credsDir) env.FAKE_AGENT_CREDS = request.credsDir;
		return env;
	},
	stdin: claude.stdin,
	stopTask: claude.stopTask,
	userMessage: claude.userMessage,
	closesInputWhen: claude.closesInputWhen,
	parse: claude.parse,
	isAuthError: (text) => /fake-agent: not signed in/.test(text),
	usageLimit: (text) => usageLimitOf(text),
};
