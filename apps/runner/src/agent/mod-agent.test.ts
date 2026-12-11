import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { adapterFor, ADAPTERS } from "./adapters/index.ts";
import { MOD_AGENT_KEY, modAgentAdapter, modAgentCommand, modAgentDir, writeModAgent, type ModAgentParams } from "./mod-agent.ts";

const agent: ModAgentParams = { mod: "llm", command: ["bun", "agent/acp.ts", "--fast"], keyEnv: "OPENAI_COMPAT_KEY", files: { "agent/acp.ts": "console.log(1);\n", "mod.json": "{}" } };
const request = { credsDir: null, toolsDir: "/opt/yard", model: "qwen3" };

describe("a mod's agent on the runner", () => {
	test("Yard's own providers get their adapters; a mod's gets yard-acp around its command", () => {
		expect(adapterFor({ provider: "claude" })).toBe(ADAPTERS.claude);
		const adapter = adapterFor({ provider: "mod:llm.local", modAgent: agent });
		expect(adapter.argv({ ...request, modDir: "/tmp/yard-mod-agents/llm-1" })).toEqual(["bun", "/opt/yard/yard-acp.ts", "--key-env", "OPENAI_COMPAT_KEY", "--model", "qwen3", "--", "bun", "/tmp/yard-mod-agents/llm-1/agent/acp.ts", "--fast"]);
		expect(adapter.env({ ...request, apiKey: "k" })).toEqual({ OPENAI_COMPAT_KEY: "k" });
		expect(modAgentAdapter("mod:llm.local", { ...agent, keyEnv: undefined }).env({ ...request, apiKey: "k" })).toEqual({ [MOD_AGENT_KEY]: "k" });
		// Setup answers go in, never over the key or what the box needs.
		const withEnv = modAgentAdapter("mod:llm.local", { ...agent, env: { LLM_URL: "http://localhost:1234", OPENAI_COMPAT_KEY: "x", PATH: "/evil", LD_PRELOAD: "x" } });
		expect(withEnv.env({ ...request, apiKey: "k" })).toEqual({ LLM_URL: "http://localhost:1234", OPENAI_COMPAT_KEY: "k" });
		expect(() => adapterFor({ provider: "mod:llm.local" })).toThrow();
	});

	test("only arguments that are the mod's files become paths", () => {
		expect(modAgentCommand(agent, "/d")).toEqual(["bun", "/d/agent/acp.ts", "--fast"]);
	});

	test("the folder is named by the files: another version, another folder", () => {
		expect(modAgentDir(agent)).toBe(modAgentDir({ ...agent, command: ["x"] }));
		expect(modAgentDir(agent)).not.toBe(modAgentDir({ ...agent, files: { ...agent.files, "agent/acp.ts": "changed" } }));
	});

	test("writes the files into the box once, never outside the folder, with the box's node_modules linked", async () => {
		const base = tempDir("yard-mod-agent-");
		const home = join(base, "home");
		const tools = join(base, "tools");
		mkdirSync(join(tools, "node_modules"), { recursive: true });
		mkdirSync(home);
		const spec: BoxSpec = { id: "ws-m", kind: "workspace", workspaceId: "ws_m", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: { TMPDIR: base }, limits: {} };
		const driver = new ProcessDriver(true, { toolsDir: tools });
		const files = { ...agent.files, "../escape.ts": "no" };
		const dir = await writeModAgent(driver, spec, { ...agent, files });
		expect(readFileSync(join(dir, "agent/acp.ts"), "utf8")).toBe("console.log(1);\n");
		expect(realpathSync(join(dir, "node_modules"))).toBe(realpathSync(join(tools, "node_modules")));
		expect(existsSync(join(dir, "..", "escape.ts"))).toBe(false);
		// The same version again: the same folder, left as it was.
		expect(await writeModAgent(driver, spec, { ...agent, files })).toBe(dir);
	});
});
