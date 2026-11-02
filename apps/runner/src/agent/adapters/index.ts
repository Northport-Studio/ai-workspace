import type { AgentProvider } from "@yard/shared/contract";
import type { AgentAdapter } from "../adapter.ts";
import { acpAdapter } from "./acp.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { cursor } from "./cursor.ts";
import { fake } from "./fake.ts";

const grok = acpAdapter({ provider: "grok", command: ["grok", "agent", "--always-approve", "--no-leader", "stdio"], envKey: "GROK_CODE_XAI_API_KEY", homeEnv: "GROK_HOME", transcriptDirs: ["sessions"] });
const gemini = acpAdapter({ provider: "gemini", command: ["gemini", "--acp"], envKey: "GEMINI_API_KEY", homeEnv: "GEMINI_CLI_HOME", transcriptDirs: [".gemini/tmp", ".gemini/history"] });

export const ADAPTERS: Record<AgentProvider, AgentAdapter> = { claude, codex, cursor, grok, gemini, fake };
