import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";

export const API_KEY_HINT: Partial<Record<AgentProvider, string>> = {
	claude: "An Anthropic API key (sk-ant-…). Usage is billed to that key's account.",
	codex: "An OpenAI API key.",
	cursor: "A Cursor API key.",
};
