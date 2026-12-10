import { isModProvider, type BuiltinProvider } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import { modAgentAdapter } from "../mod-agent.ts";
import type { AgentAdapter } from "../adapter.ts";
import { acpAdapter } from "./acp.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { cursor } from "./cursor.ts";
import { fake } from "./fake.ts";

const grok = acpAdapter({ provider: "grok", command: ["grok", "agent", "--always-approve", "stdio"], envKey: "GROK_CODE_XAI_API_KEY" });

export const ADAPTERS: Record<BuiltinProvider, AgentAdapter> = { claude, codex, cursor, grok, fake };

/** The adapter a session runs with: Yard's own by provider, or a mod's agent from what the turn brings. */
export function adapterFor(params: Pick<AgentTurnParams, "provider" | "modAgent">): AgentAdapter {
	if (isModProvider(params.provider)) {
		if (!params.modAgent) throw new Error(`${params.provider} came without its mod's files`);
		return modAgentAdapter(params.provider, params.modAgent);
	}
	return ADAPTERS[params.provider];
}
