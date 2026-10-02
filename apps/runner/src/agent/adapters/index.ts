import type { AgentProvider } from "@horus/shared/contract";
import type { AgentAdapter } from "../adapter.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { cursor } from "./cursor.ts";
import { fake } from "./fake.ts";

export const ADAPTERS: Record<AgentProvider, AgentAdapter> = { claude, codex, cursor, fake };
