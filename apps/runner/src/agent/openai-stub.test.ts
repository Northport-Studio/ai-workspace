import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import type { AgentEvent } from "@yard/shared/contract";
import { newParseState } from "./adapter.ts";
import { ADAPTERS } from "./adapters/index.ts";
import { STUB_REPLY, startOpenAiStub } from "./openai-stub.ts";

/** The real Qwen Code CLI: `QWEN_BIN`, else `qwen` on the PATH. Without it the turn is skipped. */
const QWEN = process.env.QWEN_BIN || Bun.which("qwen");
/** The real opencode CLI: `OPENCODE_BIN`, else `opencode` on the PATH. */
const OPENCODE = process.env.OPENCODE_BIN || Bun.which("opencode");

/** Runs `bin` as `provider`'s adapter would, the prompt on stdin, and parses what it printed. */
async function turn(provider: "qwen" | "opencode", bin: string, request: Parameters<(typeof ADAPTERS)["qwen"]["env"]>[0], cwd: string): Promise<AgentEvent[]> {
	const [, ...args] = ADAPTERS[provider].argv(request);
	const proc = Bun.spawn([bin, ...args], { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...ADAPTERS[provider].env(request) } });
	proc.stdin.write("Run `echo hello from the stub`, then write hello.txt.");
	await proc.stdin.end();
	const out = await new Response(proc.stdout).text();
	await proc.exited;
	const state = newParseState();
	return out.split("\n").flatMap((line) => ADAPTERS[provider].parse(line, state));
}

describe("a turn against an OpenAI-compatible endpoint", () => {
	const dir = mkdtempSync(join(tmpdir(), "yard-stub-turn-"));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	test.skipIf(!QWEN)("Qwen Code runs one turn on the account's base URL, key and model", async () => {
		const stub = startOpenAiStub({ cwd: dir });
		try {
			const request = { credsDir: join(dir, "creds"), toolsDir: "/opt/yard", apiKey: "sk-stub-key-0123456789", baseUrl: stub.url, model: "stub-model" };
			const events = await turn("qwen", QWEN!, request, dir);
			// The request reached the stub with the account's key and model.
			const calls = stub.requests.filter((r) => r.path.endsWith("/chat/completions"));
			expect(calls.length).toBeGreaterThanOrEqual(3);
			expect(calls.every((r) => r.authorization === "Bearer sk-stub-key-0123456789" && r.model === "stub-model")).toBe(true);
			// A tool call, start and end, then the streamed reply and the turn's usage.
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "start", kind: "run", detail: "echo hello from the stub" }));
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "run", ok: true }));
			const text = events.filter((e) => e.type === "message" || e.type === "text.delta").map((e) => (e as { text: string }).text);
			expect(text.join("")).toContain(STUB_REPLY);
			expect(events.some((e) => e.type === "usage")).toBe(true);
			expect(readFileSync(join(dir, "hello.txt"), "utf8")).toContain("hello");
		} finally {
			stub.stop();
		}
	}, 120_000);

	test.skipIf(!OPENCODE)("opencode runs one turn on the account's endpoint as its own provider", async () => {
		const cwd = mkdtempSync(join(dir, "opencode-"));
		const stub = startOpenAiStub({ cwd });
		try {
			const request = { credsDir: join(cwd, ".creds"), toolsDir: "/opt/yard", apiKey: "sk-stub-key-0123456789", baseUrl: stub.url, model: "stub-model" };
			const events = await turn("opencode", OPENCODE!, request, cwd);
			const calls = stub.requests.filter((r) => r.path.endsWith("/chat/completions") && r.model === "stub-model");
			expect(calls.length).toBeGreaterThanOrEqual(3);
			expect(calls.every((r) => r.authorization === "Bearer sk-stub-key-0123456789")).toBe(true);
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "start", kind: "run", detail: "echo hello from the stub" }));
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "run", ok: true }));
			expect(events).toContainEqual({ type: "message", text: STUB_REPLY });
			expect(events.some((e) => e.type === "usage")).toBe(true);
		} finally {
			stub.stop();
		}
	}, 120_000);
});
