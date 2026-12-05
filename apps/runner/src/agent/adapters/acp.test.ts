/**
 * The ACP bridge end to end: real `yard-acp` talking to a scripted agent built on the SDK's agent side. The
 * adapters run as they do in production; only the `grok` and `gemini` on PATH are the scripted agent. No real key is involved: the
 * Grok CLI itself has not been run (`experimental` in the catalog).
 */
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
	// Sessions live where the real CLIs keep them when the turn links them there (a chat), else in one shared place.
	const stub = (name: string, home: string, linked: string, extra = "") => {
		writeFileSync(join(scratch, name), `#!/bin/sh\necho "$@" > "${scratch}/${name}-args"\n${extra}export FAKE_ACP_DIR="${scratch}"\n[ -L "$${home}/${linked}" ] && export FAKE_ACP_DIR="$${home}/${linked}"\nexec bun "${FAKE}"\n`);
		chmodSync(join(scratch, name), 0o755);
	};
	const login = `if [ "$1" = login ]; then cat "${join(import.meta.dir, "..", "login", "__fixtures__", "grok-device-login.txt")}"; sleep 0.3; mkdir -p "$GROK_HOME/docs" "$GROK_HOME/logs" "$GROK_HOME/sessions"; echo manual > "$GROK_HOME/docs/guide.md"; echo line > "$GROK_HOME/logs/unified.jsonl"; echo s > "$GROK_HOME/sessions/one"; echo id > "$GROK_HOME/agent_id"; echo signed-in > "$GROK_HOME/auth.json"; exit 0; fi\n`;
	stub("grok", "GROK_HOME", "sessions", login);
	stub("gemini", "GEMINI_CLI_HOME", ".gemini/tmp");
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
		expect(readFileSync(join(scratch, "grok-args"), "utf8").trim()).toBe("agent --always-approve --no-leader stdio");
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
		expect(ADAPTERS.grok.argv(request)).toEqual(["bun", "/opt/yard/yard-acp.ts", "--key-env", "GROK_CODE_XAI_API_KEY", "--model", "m", "--resume", "s", "--", "grok", "agent", "--always-approve", "--no-leader", "stdio"]);
		expect(ADAPTERS.grok.env({ ...request, apiKey: undefined })).toEqual({});
		// Its own directory, so a sign-in in the workspace home cannot outrank the key.
		expect(ADAPTERS.grok.env({ ...request, credsDir: "/run/creds/t1" })).toEqual({ GROK_HOME: "/run/creds/t1", GROK_CODE_XAI_API_KEY: KEYS.alex });
	});

	test("the bridge's own lines are scrubbed", async () => {
		const { raw } = await bridge("@@leak SOME_KEY", ["--key-env", "SOME_KEY"], { SOME_KEY: "secret-value-123456" });
		expect(raw).not.toContain("secret-value-123456");
		expect(raw).toContain("[redacted]");
	});
});

describe("the parser", () => {
	const adapter = acpAdapter({ provider: "grok", command: ["x"], envKey: "K", homeEnv: "H", transcriptDirs: [] });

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

describe.each(["grok", "gemini"] as const)("%s across a chat", (provider) => {
	const keyEnv = { grok: "GROK_CODE_XAI_API_KEY", gemini: "GEMINI_API_KEY" }[provider];
	const key = `${provider}-chat-key-0000000000000000`;

	test("text and a tool on a key, then a resume that finds the session only through the chat's folder, and no key anywhere", async () => {
		const chatId = `chat-${provider}`;
		const first = await finished(turn({ provider, chatId, apiKey: key, prompt: `@@say Hello.\n@@tool ls\n@@leak ${keyEnv}` }));
		const session = first.find((e) => e.type === "session") as { id: string };
		expect(replies(first)[0]).toBe("Hello.");
		expect(first.filter((e) => e.type === "tool")).toMatchObject([{ phase: "start" }, { phase: "end", ok: true }]);
		expect(JSON.stringify(first)).not.toContain(key);
		expect(JSON.stringify(first)).toContain("[redacted]");
		const second = await finished(turn({ provider, chatId, apiKey: key, resume: session.id, prompt: "@@remember" }));
		expect((second.find((e) => e.type === "session") as { id: string }).id).toBe(session.id);
		expect(replies(second)).toEqual([expect.stringContaining("earlier: Hello.")]);
		// Another chat of the same workspace has its own folder: that session is not there.
		const other = await finished(turn({ provider, chatId: `other-${provider}`, apiKey: key, resume: session.id, prompt: "@@say Fresh." }));
		expect((other.find((e) => e.type === "session") as { id: string }).id).not.toBe(session.id);
	});
});

describe("Grok's own sign-in", () => {
	const bundleOf = async (text: string) => {
		const dir = mkdtempSync(join(scratch, "bundle-"));
		writeFileSync(join(dir, "auth.json"), text);
		const tar = Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]);
		return Buffer.from(tar.stdout).toString("base64");
	};

	test("the URL and code come out of `grok login --device-auth`, and the bundle holds the sign-in alone", async () => {
		const events: { type: string; url?: string; userCode?: string; bundle?: string; message?: string }[] = [];
		let ended = false;
		await t.runner.registry.openStream("agent.login", { loginId: "login-grok", provider: "grok" }, { sid: "l", write: (c) => events.push(c as never), end: () => (ended = true), onData() {}, onEnd() {} });
		await until(() => ended, 15_000, "the sign-in to finish");
		expect(events.find((e) => e.type === "error")).toBeUndefined();
		expect(events.find((e) => e.type === "device")).toMatchObject({ url: "https://accounts.x.ai/oauth2/device?user_code=ABCD-EFGH", userCode: "ABCD-EFGH" });
		const done = events.find((e) => e.type === "authorized")!;
		const listed = Bun.spawnSync(["tar", "-tzf", "-"], { stdin: Buffer.from(done.bundle!, "base64") }).stdout.toString().split("\n").filter((f) => f && !f.endsWith("/"));
		expect(listed).toEqual(["./auth.json"]);
	});

	test("two people's sign-ins: each turn reads its own, never the workspace home's", async () => {
		mkdirSync(join(home, ".grok"), { recursive: true });
		writeFileSync(join(home, ".grok", "auth.json"), "from-the-home");
		const [alex, hannah, key] = await Promise.all([
			finished(turn({ prompt: "@@file GROK_HOME auth.json", credentials: await bundleOf("alex-sign-in") })),
			finished(turn({ prompt: "@@file GROK_HOME auth.json", credentials: await bundleOf("hannah-sign-in") })),
			finished(turn({ prompt: "@@file GROK_HOME auth.json", apiKey: "xai-key-turn-000000000000" })),
		]);
		expect(replies(alex)).toEqual(["alex-sign-in"]);
		expect(replies(hannah)).toEqual(["hannah-sign-in"]);
		expect(replies(key)).toEqual(["absent"]);
	});
});

test("a turn takes what the agent started with it: a child that ignores nothing is gone once the bridge is", async () => {
	const pidFile = join(scratch, "child-pid");
	const wrapper = join(scratch, "wrapper");
	writeFileSync(wrapper, `#!/bin/sh\nsleep 60 &\necho $! > "${pidFile}"\nbun "${FAKE}"\n`);
	chmodSync(wrapper, 0o755);
	const proc = Bun.spawn(["bun", join(BOX, "yard-acp.ts"), "--", wrapper], { stdin: new Blob(["@@say Bye."]), stdout: "pipe", stderr: "ignore", env: { PATH: process.env.PATH!, NODE_PATH: nodePath, FAKE_ACP_DIR: scratch } });
	await proc.exited;
	const pid = Number(readFileSync(pidFile, "utf8"));
	await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 3_000, "the child to go");
});

describe("the catalog", () => {
	test.each(["grok", "gemini"] as const)("%s is experimental, takes a key, and offers no terminal: the adapter agrees", (provider) => {
		const entry = AGENT_CATALOG.find((a) => a.provider === provider)!;
		expect(entry).toMatchObject({ experimental: true, models: [], defaultModel: "", keyHint: expect.any(String) });
		expect(capabilitiesOf(provider)).toMatchObject({ terminal: false, effort: false, steering: false, subagents: false });
		expect(ADAPTERS[provider].interactiveArgv).toBeUndefined();
	});

	test("only ACP agents are experimental, and an agent with no sign-in has a key to ask for", () => {
		expect(AGENT_CATALOG.filter((a) => a.experimental).map((a) => a.provider)).toEqual(["grok", "gemini"]);
		for (const agent of AGENT_CATALOG) if (agent.login === "none") expect(agent.keyHint).toBeTruthy();
	});

	test("a runner refuses to sign gemini in", async () => {
		const events: unknown[] = [];
		let ended = false;
		await t.runner.registry.openStream("agent.login", { loginId: "login-gemini", provider: "gemini" }, { sid: "l", write: (c) => events.push(c), end: () => (ended = true), onData() {}, onEnd() {} });
		await until(() => ended, 5_000, "the refusal");
		expect(events).toEqual([{ type: "error", message: "This agent has no sign-in: add an API key." }]);
	});
});
