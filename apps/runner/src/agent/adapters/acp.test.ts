/**
 * The ACP bridge end to end: real `yard-acp` talking to a scripted agent built on the SDK's agent side. The Grok
 * adapter runs as it does in production; only the `grok` on PATH is the scripted agent. No real key is involved: the
 * Grok CLI itself has not been run (`experimental` in the catalog).
 */
import { chmodSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { AGENT_CATALOG, type AgentEvent, capabilitiesOf } from "@yard/shared/contract";
import { createTestRunner, type TestRunner } from "../../testing/harness.ts";
import { until } from "../../testing/stack.ts";
import { newParseState } from "../adapter.ts";
import { acpAdapter } from "./acp.ts";
import { ADAPTERS } from "./index.ts";

const WS = "ws_acp00000000000000000000000";
const BOX = join(import.meta.dir, "..", "..", "..", "..", "..", "docker", "box");
const scratch = mkdtempSync(join(tmpdir(), "yard-acp-"));
const FAKE = join(BOX, "fake-acp-agent.ts");
const previous = { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH };
let t: TestRunner;
let home: string;

/** `docker/box` has no node_modules here; in a box the SDK is in /opt/yard/node_modules. */
const nodePath = join(import.meta.dir, "..", "..", "..", "node_modules");

function turn(extra: Record<string, unknown>) {
	const chunks: AgentEvent[] = [];
	let ended: number | null = null;
	const listeners: ((chunk: unknown) => void)[] = [];
	t.runner.registry.openStream("agent.turn", { workspaceId: WS, turnId: `t${Math.random().toString(36).slice(2, 8)}`, provider: "grok", ...extra }, { sid: "s", write: (c) => chunks.push(c as AgentEvent), end: (code) => (ended = code ?? 0), onData: (l) => listeners.push(l), onEnd() {} });
	return { chunks, send: (c: unknown) => listeners.forEach((l) => l(c)), get ended() { return ended; } };
}
const finished = async (s: ReturnType<typeof turn>) => {
	await until(() => s.ended !== null, 20_000, "turn end");
	return s.chunks;
};
const replies = (events: AgentEvent[]) => events.flatMap((e) => (e.type === "message" ? [e.text] : []));
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

/** Runs the bridge alone, for what an agent's setup changes. */
async function bridge(prompt: string, flags: string[], env: Record<string, string> = {}) {
	const proc = Bun.spawn(["bun", join(BOX, "yard-acp.ts"), ...flags, "--", "bun", FAKE], { stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH!, NODE_PATH: nodePath, FAKE_ACP_DIR: scratch, ...env } });
	const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
	return { code: proc.exitCode, lines: out.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>), raw: out };
}

beforeAll(async () => {
	const stub = join(scratch, "grok");
	writeFileSync(stub, `#!/bin/sh\necho "$@" > "${scratch}/grok-args"\nexport FAKE_ACP_DIR="${scratch}"\nexec bun "${FAKE}"\n`);
	chmodSync(stub, 0o755);
	process.env.PATH = `${scratch}:${process.env.PATH}`;
	process.env.NODE_PATH = nodePath;
	t = createTestRunner({ RUNNER_AGENT_CONCURRENCY: "4", RUNNER_AGENT_SETTLE_MS: "50", RUNNER_AGENT_LOAD_SETTLE_MS: "200" });
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
});
afterAll(async () => {
	await t.stop();
	process.env.PATH = previous.PATH;
	if (previous.NODE_PATH === undefined) delete process.env.NODE_PATH;
	else process.env.NODE_PATH = previous.NODE_PATH;
});

describe("a turn through yard-acp", () => {
	test("text, a tool whose permission is approved, stop, then resume with session/load", async () => {
		const first = await finished(turn({ prompt: "@@say Starting.\n@@tool ls\n@@usage 10 100\n@@say Finished.", apiKey: "xai-first-turn-key-000" }));
		expect(readFileSync(join(scratch, "grok-args"), "utf8").trim()).toBe("agent --always-approve stdio");
		const session = first.find((e) => e.type === "session") as { id: string };
		expect(session.id).toStartWith("acp-");
		expect(replies(first)).toEqual(["Starting.", "Finished."]);
		expect(first.filter((e) => e.type === "tool")).toMatchObject([
			{ phase: "start", kind: "run", label: "Run ls", detail: "/work/notes.md" },
			{ phase: "end", ok: true, output: "permission: always" },
		]);
		expect(first.find((e) => e.type === "usage")).toMatchObject({ contextTokens: 10, contextWindow: 100 });
		expect(first.at(-1)).toMatchObject({ type: "done", code: 0 });
		expect(first.some((e) => e.type === "error")).toBe(false);

		const second = await finished(turn({ prompt: "@@remember", resume: session.id, apiKey: "xai-first-turn-key-000" }));
		expect((second.find((e) => e.type === "session") as { id: string }).id).toBe(session.id);
		// `session/load` replays the conversation: none of that is told again.
		expect(replies(second)).toEqual(["earlier: Starting. / Finished."]);
	});

	test("a session that is gone: the turn starts a new one instead of failing", async () => {
		const events = await finished(turn({ prompt: "@@say Fresh.", resume: "acp-gone", apiKey: "xai-first-turn-key-000" }));
		expect((events.find((e) => e.type === "session") as { id: string }).id).not.toBe("acp-gone");
		expect(replies(events).at(-1)).toContain("Fresh.");
		expect(events.at(-1)).toMatchObject({ type: "done", code: 0 });
	});

	test("cancelling sends session/cancel on SIGTERM, and the bridge ends before it would be killed", async () => {
		const s = turn({ prompt: "@@say Waiting.\n@@hang", apiKey: "xai-first-turn-key-000" });
		await until(() => s.chunks.some((e) => e.type === "text.delta"), 15_000, "the agent to start");
		const at = Date.now();
		s.send({ type: "cancel" });
		await finished(s);
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", cancelled: true });
		expect(Date.now() - at).toBeLessThan(2_000);
	});

	test("the bridge alone: a model is asked of the session, stop reasons are told", async () => {
		const { lines, code } = await bridge("@@say Hi.\n@@stop refusal", ["--model", "large"]);
		expect(code).toBe(0);
		expect(lines[0]).toMatchObject({ type: "session", model: "large" });
		expect(lines.at(-1)).toEqual({ type: "stop", stopReason: "refusal" });
	});

	test("an agent that asks to authenticate gets the method the key answers, never a terminal's", async () => {
		const asked = await bridge("@@say In.", ["--key-env", "SOME_KEY"], { FAKE_ACP_AUTH: "1", SOME_KEY: "secret-value-123456" });
		expect(asked.lines.map((l) => l.type)).toEqual(["session", "text", "stop"]);
		const noKey = await bridge("@@say In.", ["--key-env", "SOME_KEY"], { FAKE_ACP_AUTH: "1" });
		expect(noKey.lines).toMatchObject([{ type: "error", code: "auth_required" }]);
		expect(noKey.code).toBe(1);
	});

	test("an agent that cannot load sessions says the session is missing", async () => {
		const { lines } = await bridge("@@say x", ["--resume", "acp-any"], { FAKE_ACP_NO_LOAD: "1" });
		expect(ADAPTERS.grok.sessionMissing!(JSON.stringify(lines[0]))).toBe(true);
	});
});

describe("two people's keys", () => {
	const KEYS = { alex: "xai-alex-key-aaaaaaaaaaaaaaaa", hannah: "xai-hannah-key-hhhhhhhhhhhhhh" };

	test("each turn's agent has only its sender's key, concurrently, and a printed key never leaves the turn", async () => {
		const [alex, hannah, nobody] = await Promise.all([
			finished(turn({ prompt: "@@env GROK_CODE_XAI_API_KEY\n@@leak GROK_CODE_XAI_API_KEY", apiKey: KEYS.alex })),
			finished(turn({ prompt: "@@env GROK_CODE_XAI_API_KEY\n@@leak GROK_CODE_XAI_API_KEY", apiKey: KEYS.hannah })),
			finished(turn({ prompt: "@@env GROK_CODE_XAI_API_KEY" })),
		]);
		expect(replies(alex)[0]).toStartWith(sha(KEYS.alex));
		expect(replies(hannah)[0]).toStartWith(sha(KEYS.hannah));
		expect(replies(nobody)).toEqual(["unset"]);
		const said = JSON.stringify([alex, hannah, nobody]);
		expect(said).not.toContain(KEYS.alex);
		expect(said).not.toContain(KEYS.hannah);
		expect(said).toContain("[redacted]");

		// Nothing was written down either: not in the workspace, not in its run directory.
		const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
			const path = join(dir, name);
			const st = statSync(path, { throwIfNoEntry: false });
			return !st ? [] : st.isDirectory() ? walk(path) : st.size < 1_000_000 ? [path] : [];
		});
		for (const file of walk(home)) {
			const text = readFileSync(file, "latin1");
			expect(text.includes(KEYS.alex) || text.includes(KEYS.hannah)).toBe(false);
		}
	});

	test("the key goes in the environment, never on the command line", () => {
		const request = { credsDir: null, apiKey: KEYS.alex, toolsDir: "/opt/yard", model: "m", resume: "s" };
		expect(ADAPTERS.grok.env(request)).toEqual({ GROK_CODE_XAI_API_KEY: KEYS.alex });
		expect(ADAPTERS.grok.argv(request)).toEqual(["bun", "/opt/yard/yard-acp.ts", "--key-env", "GROK_CODE_XAI_API_KEY", "--model", "m", "--resume", "s", "--", "grok", "agent", "--always-approve", "stdio"]);
		expect(ADAPTERS.grok.env({ ...request, apiKey: undefined })).toEqual({});
	});

	test("the bridge's own lines are scrubbed", async () => {
		const { raw } = await bridge("@@leak SOME_KEY", ["--key-env", "SOME_KEY"], { SOME_KEY: "secret-value-123456" });
		expect(raw).not.toContain("secret-value-123456");
		expect(raw).toContain("[redacted]");
	});
});

describe("the parser", () => {
	const adapter = acpAdapter({ provider: "grok", command: ["x"], envKey: "K" });

	test("reads the committed lines of yard-acp", () => {
		const state = newParseState();
		const events = readFileSync(join(import.meta.dir, "__fixtures__", "acp.jsonl"), "utf8").trim().split("\n").flatMap((line) => adapter.parse(line, state));
		expect(events).toEqual([
			{ type: "session", id: "acp-63c4f875-a427-4a87-b9fc-f82cb8cae23a", model: "large" },
			{ type: "text.delta", text: "hel" },
			{ type: "text.delta", text: "lo" },
			{ type: "message", text: "hello" },
			{ type: "tool", id: "call-91f0196d", phase: "start", kind: "run", label: "Run ls", detail: "/work/notes.md", input: expect.stringContaining("ls") },
			{ type: "tool", id: "call-91f0196d", phase: "end", kind: "run", label: "Run ls", ok: true, output: "permission: always" },
			{ type: "todos", items: [{ text: "Read the notes", status: "completed" }] },
			{ type: "usage", contextTokens: 10, contextWindow: 100 },
			{ type: "text.delta", text: "done" },
			{ type: "message", text: "done" },
		]);
		expect(state.sawResult).toBe(true);
	});

	test("errors, auth and usage limits; junk is ignored", () => {
		const state = newParseState();
		expect(adapter.parse("not json", state)).toEqual([]);
		expect(adapter.parse('{"type":"mystery"}', state)).toEqual([]);
		expect(adapter.parse('{"type":"error","code":"auth_required","message":"Nope"}', state)).toEqual([{ type: "error", message: "Nope", auth: true }]);
		expect(adapter.isAuthError("401 Unauthorized")).toBe(true);
		expect(adapter.isAuthError("disk full")).toBe(false);
		expect(adapter.usageLimit("You've hit your usage limit")).toEqual({});
	});
});

describe("the catalog", () => {
	test("grok is experimental, has no sign-in, and offers no terminal: the adapter agrees", () => {
		const grok = AGENT_CATALOG.find((a) => a.provider === "grok")!;
		expect(grok).toMatchObject({ experimental: true, login: "none", models: [], defaultModel: "" });
		expect(capabilitiesOf("grok")).toMatchObject({ terminal: false, effort: false, steering: false, subagents: false });
		expect(ADAPTERS.grok.interactiveArgv).toBeUndefined();
		for (const other of AGENT_CATALOG.filter((a) => a.provider !== "grok")) expect(other.experimental).toBeFalsy();
	});

	test("a runner refuses to sign grok in", async () => {
		const events: unknown[] = [];
		let ended = false;
		await t.runner.registry.openStream("agent.login", { loginId: "login-grok", provider: "grok" }, { sid: "l", write: (c) => events.push(c), end: () => (ended = true), onData() {}, onEnd() {} });
		await until(() => ended, 5_000, "the refusal");
		expect(events).toEqual([{ type: "error", message: "This agent has no sign-in: add an API key." }]);
	});
});
