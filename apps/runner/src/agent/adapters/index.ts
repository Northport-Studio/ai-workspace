import type { AgentProvider } from "@yard/shared/contract";
import type { AgentAdapter } from "../adapter.ts";
import { acpAdapter } from "./acp.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { cursor } from "./cursor.ts";
import { fake } from "./fake.ts";

const grok = acpAdapter({ provider: "grok", command: ["grok", "agent", "--always-approve", "stdio"], envKey: "GROK_CODE_XAI_API_KEY" });

export const ADAPTERS: Record<AgentProvider, AgentAdapter> = { claude, codex, cursor, grok, fake };
