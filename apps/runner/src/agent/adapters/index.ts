import type { AgentProvider } from "@yard/shared/contract";
import type { AgentAdapter } from "../adapter.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { cursor } from "./cursor.ts";
import { fake } from "./fake.ts";
import { opencode } from "./opencode.ts";
import { qwen } from "./qwen.ts";

export const ADAPTERS: Record<AgentProvider, AgentAdapter> = { claude, codex, cursor, qwen, opencode, fake };
