import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, boxOf, groupBlocks, noteFragmentName, noteHeightFor, readBlocks, updateBlock } from "@yard/shared/canvas";
import type { AgentEvent, AgentLoginEvent } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { type ApiChannel, RpcError, type StreamContext } from "../rpc.ts";
import { DEFAULT_LOAD_POLICY } from "@yard/shared/protocol";
import { LoadMonitor, type LoadSample } from "../load.ts";
import { usageLimitOf } from "./adapter.ts";
import { ADAPTERS } from "./adapters/index.ts";
import { listTurnProcesses } from "./background.ts";
import type { Runner } from "../runner.ts";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";
import { USER_HOME_DIR } from "../fs/layout.ts";
import { until } from "../testing/stack.ts";

const WS = "ws_agent000000000000000000000";
let t: TestRunner;
let home: string;

/** Opens a stream the way the link would, collecting what the runner writes. */
function openStream<E>(name: "agent.turn" | "agent.login" | "agent.terminal" | "pty.open", params: unknown) {
	const chunks: E[] = [];
	const dataListeners: ((chunk: unknown) => void)[] = [];
	const endListeners: ((info: { dropped: boolean }) => void)[] = [];
	let ended: number | null = null;
	const ctx: StreamContext = {
		sid: "s",
		write: (chunk) => chunks.push(chunk as E),
		end: (code) => (ended = code ?? 0),
		onData: (l) => dataListeners.push(l),
		onEnd: (l) => endListeners.push(l),
	};
	const opened = t.runner.registry.openStream(name, params, ctx);
	return {
		chunks,
		opened,
		send: (chunk: unknown) => dataListeners.forEach((l) => l(chunk)),
		/** The link went away under the stream. */
		drop: () => endListeners.forEach((l) => l({ dropped: true })),
		/** The API ended the stream itself. */
		close: () => endListeners.forEach((l) => l({ dropped: false })),
		get ended() {
			return ended;
		},
	};
}

const turn = (extra: Record<string, unknown>) => openStream<AgentEvent>("agent.turn", { workspaceId: WS, turnId: `t${Math.random().toString(36).slice(2, 8)}`, provider: "fake", ...extra });
const text = (events: AgentEvent[]) => events.filter((e) => e.type === "message").map((e) => (e as { text: string }).text).join("\n");

beforeAll(async () => {
	t = createTestRunner({ RUNNER_AGENT_CONCURRENCY: "1", RUNNER_AGENT_SETTLE_MS: "50", RUNNER_AGENT_LOAD_SETTLE_MS: "200" });
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
});
afterAll(() => t.stop());

describe("agent turns", () => {
	test("a turn streams text, tool steps and a plan, writes files in the box, and ends once", async () => {
		const s = turn({ prompt: "@@say Starting.\n@@todo Read the notes | Write summary\n@@write canvas/summary.md\n# Summary\n\nAll good.\n@@end\n@@step 2\n@@say Finished.", author: { name: "Alex Kim", email: "alex@northport.dev" } });
		await until(() => s.ended !== null, 10_000, "turn end");
		const types = s.chunks.map((e) => e.type);
		expect(types[0]).toBe("started");
		expect(types.filter((x) => x === "done")).toEqual(["done"]);
		expect(s.chunks.find((e) => e.type === "session")).toBeDefined();
		expect(s.chunks.filter((e) => e.type === "text.delta").length).toBeGreaterThan(0);
		expect(text(s.chunks)).toBe("Starting.\nFinished.");
		expect(s.chunks).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "edit", label: "Wrote summary.md", ok: true }));
		const plans = s.chunks.filter((e) => e.type === "todos") as { items: { status: string }[] }[];
		expect(plans.at(-1)!.items.map((i) => i.status)).toEqual(["completed", "completed"]);
		expect(readFileSync(join(home, "canvas", "summary.md"), "utf8")).toBe("# Summary\n\nAll good.\n");
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });

		// The file the agent wrote is on the canvas as a note by the time the turn ends.
		const doc = await t.runner.docs.open({ workspaceId: WS, container: null });
		expect(readBlocks(doc.doc).some((b) => b.type === "note" && b.file === "canvas/summary.md")).toBe(true);
	});

	test("a background subagent keeps the turn open until it is done, which ends once; its work is filed under it", async () => {
		const s = turn({ prompt: "@@subagent Count files | 300 | background\n@@say Launched." });
		await until(() => s.ended !== null, 15_000, "turn end");
		expect(s.chunks.filter((e) => e.type === "done")).toEqual([{ type: "done", code: 0 }]);
		const subagents = s.chunks.filter((e) => e.type === "subagent") as Extract<AgentEvent, { type: "subagent" }>[];
		expect(subagents.at(-1)).toMatchObject({ description: "Count files", background: true, status: "completed", summary: "Count files: finished" });
		const id = subagents[0]!.id;
		expect(s.chunks).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "run", parent: id }));
		expect(text(s.chunks.filter((e) => e.type !== "message" || !e.parent))).toBe("Launched.\nBackground work finished: Count files: finished.");
	});

	test("stopping one subagent ends only that one; the main agent finishes its turn", async () => {
		const s = turn({ prompt: "@@subagent Slow count | 20000\n@@say Carried on." });
		await until(() => s.chunks.some((e) => e.type === "subagent" && e.taskId && e.status === "running"), 10_000, "subagent started");
		const id = (s.chunks.find((e) => e.type === "subagent") as { id: string }).id;
		// Unknown ids are ignored.
		s.send({ type: "stop_task", id: "toolu_nope" });
		const startedAt = Date.now();
		s.send({ type: "stop_task", id });
		await until(() => s.ended !== null, 10_000, "turn end");
		expect(Date.now() - startedAt).toBeLessThan(5000);
		expect(s.chunks.filter((e) => e.type === "subagent").at(-1)).toMatchObject({ id, status: "stopped" });
		expect(s.chunks.at(-1)).toEqual({ type: "done", code: 0 });
		expect(text(s.chunks)).toContain("Carried on.");
	});

	test("a message sent into a running turn is answered within it, and stdin stays open until it is", async () => {
		const s = turn({ prompt: "@@say Working.\n@@sleep 600\n@@say Finished." });
		await until(() => s.chunks.some((e) => e.type === "text.delta"), 10_000, "first output");
		s.send({ type: "user_message", id: "q1", text: "<message>\nAlso check the README.\n</message>" });
		await until(() => s.ended !== null, 10_000, "turn end");
		expect(s.chunks).toContainEqual({ type: "steered", id: "q1", ok: true });
		expect(text(s.chunks)).toBe("Working.\nFinished.\nSteered: Also check the README.");
		expect(s.chunks.filter((e) => e.type === "done")).toEqual([{ type: "done", code: 0 }]);
	});

	test("a message is refused once input closed, while the turn waits in the queue, and by a CLI that takes none", async () => {
		const long = turn({ prompt: "@@sleep 1500" });
		await until(() => long.chunks.some((e) => e.type === "started"), 5000);
		const waiting = turn({ prompt: "@@say hi" });
		await until(() => waiting.chunks.some((e) => e.type === "queued"), 5000);
		waiting.send({ type: "user_message", id: "w1", text: "too early" });
		expect(waiting.chunks).toContainEqual({ type: "steered", id: "w1", ok: false });
		await until(() => waiting.ended !== null, 10_000, "queued turn ran");
		expect(text(waiting.chunks)).toBe("hi");

		// The fake agent waits a moment after its result before the runner closes stdin and it exits.
		const ending = turn({ prompt: "@@say Done here." });
		await until(() => ending.chunks.some((e) => e.type === "usage"), 10_000, "result");
		await Bun.sleep(50);
		ending.send({ type: "user_message", id: "late", text: "too late" });
		await until(() => ending.ended !== null, 10_000, "turn end");
		expect(ending.chunks.filter((e) => e.type === "steered")).toEqual(ending.chunks.some((e) => e.type === "steered") ? [{ type: "steered", id: "late", ok: false }] : []);
		expect(text(ending.chunks)).toBe("Done here.");

		const fake = ADAPTERS.fake;
		ADAPTERS.fake = { ...fake, userMessage: undefined };
		try {
			const plain = turn({ prompt: "@@say Working.\n@@sleep 600" });
			await until(() => plain.chunks.some((e) => e.type === "text.delta"), 10_000, "first output");
			plain.send({ type: "user_message", id: "p1", text: "ignored" });
			expect(plain.chunks).toContainEqual({ type: "steered", id: "p1", ok: false });
			await until(() => plain.ended !== null, 10_000, "turn end");
		} finally {
			ADAPTERS.fake = fake;
		}
	});

	test("a failing turn reports the error; an account problem is flagged as such", async () => {
		const failed = turn({ prompt: "@@fail The tests do not pass." });
		await until(() => failed.ended !== null, 10_000);
		expect(failed.chunks).toContainEqual({ type: "error", message: "The tests do not pass.", auth: false });
		expect(failed.chunks.at(-1)).toMatchObject({ type: "done", code: 1 });

		const auth = turn({ prompt: "@@authfail" });
		await until(() => auth.ended !== null, 10_000);
		expect(auth.chunks.find((e) => e.type === "error")).toMatchObject({ auth: true });
	});

	test("cancel stops the process; a second turn waits for the slot and is told its position", async () => {
		const long = turn({ prompt: "@@say one\n@@sleep 20000\n@@say never" });
		await until(() => long.chunks.some((e) => e.type === "text.delta"), 10_000, "first output");
		const queued = turn({ prompt: "@@say after" });
		await until(() => queued.chunks.some((e) => e.type === "queued"), 5000, "queued");
		expect(queued.chunks[0]).toEqual({ type: "queued", position: 1, reason: "concurrency" });
		expect(queued.chunks.some((e) => e.type === "started")).toBe(false);

		const startedAt = Date.now();
		long.send({ type: "cancel" });
		await until(() => long.ended !== null, 6000, "cancelled");
		expect(Date.now() - startedAt).toBeLessThan(4000);
		expect(long.chunks.at(-1)).toMatchObject({ type: "done", cancelled: true });
		expect(text(long.chunks)).not.toContain("never");

		await until(() => queued.ended !== null, 10_000, "queued turn ran");
		expect(text(queued.chunks)).toBe("after");
	});

	test("a queued turn can be cancelled without ever starting, and a stream the API closes stops a running turn", async () => {
		const long = turn({ prompt: "@@sleep 20000" });
		await until(() => long.chunks.some((e) => e.type === "started"), 5000);
		const waiting = turn({ prompt: "@@say hi" });
		await until(() => waiting.chunks.some((e) => e.type === "queued"), 5000);
		waiting.send({ type: "cancel" });
		expect(waiting.chunks.at(-1)).toMatchObject({ type: "done", code: 130, cancelled: true });
		long.close();
		await until(() => long.chunks.some((e) => e.type === "done"), 6000, "stopped when the stream closed");
	});

	test("a queued turn starts over the limit when asked to; a higher limit starts the ones that wait", async () => {
		const long = turn({ prompt: "@@sleep 20000" });
		await until(() => long.chunks.some((e) => e.type === "started"), 5000);
		const first = turn({ prompt: "@@say first\n@@sleep 20000" });
		const second = turn({ prompt: "@@say second" });
		await until(() => second.chunks.some((e) => e.type === "queued"), 5000);
		expect(second.chunks[0]).toEqual({ type: "queued", position: 2, reason: "concurrency" });

		// Started ahead of the queue: it runs beside the long one, and the turn behind it moves up.
		first.send({ type: "start" });
		await until(() => first.chunks.some((e) => e.type === "text.delta"), 10_000, "started over the limit");
		expect(long.ended).toBeNull();
		expect(second.chunks.at(-1)).toEqual({ type: "queued", position: 1, reason: "concurrency" });
		expect(second.chunks.some((e) => e.type === "started")).toBe(false);

		// Two run, the limit becomes three: the waiting turn fits. Back to the runner's own setting afterwards.
		expect(await t.call("runner.setConcurrency", { agentConcurrency: 3 })).toEqual({ agentConcurrency: 3 });
		await until(() => second.ended !== null, 10_000, "waiting turn ran");
		expect(text(second.chunks)).toBe("second");
		expect(await t.call("runner.setConcurrency", { agentConcurrency: null })).toEqual({ agentConcurrency: 1 });
		long.send({ type: "cancel" });
		first.send({ type: "cancel" });
		await until(() => long.ended !== null && first.ended !== null, 6000, "stopped");
	});

	test("an adapter's first-run settings are written before every headless turn when it asks for that (Claude Code's hooks)", async () => {
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "fake-oauth-token" }));
		const bundle = Buffer.from(Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]).stdout).toString("base64");
		const fake = ADAPTERS.fake;
		ADAPTERS.fake = { ...fake, firstRun: ["sh", "-c", 'echo "first run in $2" > "$1/first-run"', "sh"], firstRunEveryTurn: true };
		try {
			const s = turn({ prompt: "@@run cat $FAKE_AGENT_CREDS/first-run\n@@say ok", credentials: bundle });
			await until(() => s.ended !== null, 10_000);
			expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
			expect(JSON.stringify(s.chunks.filter((e) => e.type === "tool"))).toContain(`first run in ${home}`);
		} finally {
			ADAPTERS.fake = fake;
		}
		// Without it, a turn starts as before.
		const plain = turn({ prompt: "@@run test -e $FAKE_AGENT_CREDS/first-run || echo none\n@@say ok", credentials: bundle });
		await until(() => plain.ended !== null, 10_000);
		expect(JSON.stringify(plain.chunks.filter((e) => e.type === "tool"))).toContain("none");
	});

	test("credentials exist in the box only during the turn; refreshed tokens come back", async () => {
		// A bundle as a login would produce it.
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "fake-oauth-token" }));
		const tar = Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]);
		const bundle = Buffer.from(tar.stdout).toString("base64");

		// Transcripts the CLI leaves beside its credentials are not part of the account.
		const s = turn({ prompt: "@@run cat $FAKE_AGENT_CREDS/credentials.json && mkdir -p $FAKE_AGENT_CREDS/projects && echo transcript > $FAKE_AGENT_CREDS/projects/session.jsonl\n@@say ok", credentials: bundle, turnId: "tcreds" });
		await until(() => s.ended !== null, 10_000);
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		const credsRoot = join(t.dataDir, "run", `ws-${WS}`, "creds");
		expect(existsSync(credsRoot) ? readdirSync(credsRoot) : []).toEqual([]);
		// Unchanged credentials are not sent back.
		expect(s.chunks.some((e) => e.type === "credentials")).toBe(false);

		{
			const refreshed = turn({ prompt: "@@signedin\n@@say ok", credentials: bundle });
			await until(() => refreshed.ended !== null, 10_000);
			const returned = refreshed.chunks.find((e) => e.type === "credentials") as { bundle: string } | undefined;
			expect(returned).toBeDefined();
			const out = mkdtempSync(join(tmpdir(), "creds-out-"));
			writeFileSync(join(out, "b.tgz"), Buffer.from(returned!.bundle, "base64"));
			Bun.spawnSync(["tar", "-xzf", join(out, "b.tgz"), "-C", out]);
			expect(JSON.parse(readFileSync(join(out, "credentials.json"), "utf8"))).toMatchObject({ token: "fake-oauth-token", refreshedAt: expect.any(Number) });

			const signedOut = turn({ prompt: "@@signedin\n@@say ok" });
			await until(() => signedOut.ended !== null, 10_000);
			expect(signedOut.chunks.find((e) => e.type === "error")).toMatchObject({ auth: true });
		}
	});

	test("a turn for a person keeps their credentials and `yard` requests in their own directory, never in the shared run directory", async () => {
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "member-token" }));
		const bundle = Buffer.from(Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]).stdout).toString("base64");
		const s = turn({ prompt: '@@run printf "%s\\n%s\\n%s\\n" "$FAKE_AGENT_CREDS" "$YARD_CLI_DIR" "$HOME" > member-paths.txt; stat -c %a "$FAKE_AGENT_CREDS" >> member-paths.txt\n@@say ok', credentials: bundle, boxSession: "bs_member", member: "usr_alice", turnId: "tmember" });
		await until(() => s.ended !== null, 10_000);
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		const [creds, cli, memberHome, mode] = readFileSync(join(home, "member-paths.txt"), "utf8").trim().split("\n");
		const member = join(`${home}.members`, "ym-agent000-alice");
		expect(creds).toBe(join(member, "run", "creds", "tmember"));
		// In a folder of this box's own: the member's directory is the same in every box of the workspace.
		expect(dirname(cli ?? "")).toBe(join(member, "run", "cli"));
		expect(basename(cli ?? "")).toMatch(/^(ws|ctr)-/);
		expect(memberHome).toBe(join(member, "home"));
		expect(mode).toBe("700");
		// Their home leads to the workspace at `~/workspace`, as the workspace user's does.
		expect(readlinkSync(join(member, "home", "workspace"))).toBe(home);
		// Gone after the turn, and never in the box's shared run directory.
		expect(readdirSync(join(member, "run", "creds"))).toEqual([]);
		const shared = join(t.dataDir, "run", `ws-${WS}`, "creds");
		expect(existsSync(shared) ? readdirSync(shared) : []).toEqual([]);
	});

	test("a chat's turns keep the CLI's transcripts and resume its session; one the box no longer has starts afresh", async () => {
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "fake-oauth-token" }));
		const bundle = Buffer.from(Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]).stdout).toString("base64");
		const sessionOf = (events: AgentEvent[]) => (events.find((e) => e.type === "session") as { id: string } | undefined)?.id;

		const first = turn({ prompt: "@@say one", credentials: bundle, chatId: "cht_resume" });
		await until(() => first.ended !== null, 10_000);
		expect(first.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		const id = sessionOf(first.chunks)!;
		// The transcript is in the chat's folder of the box home, not in the credentials (which are gone).
		const kept = join(home, USER_HOME_DIR, ".yard", "agent-sessions", "cht_resume", "fake", "projects");
		expect(readdirSync(kept, { recursive: true }).some((f) => String(f).endsWith(`${id}.jsonl`))).toBe(true);
		expect(readdirSync(join(t.dataDir, "run", `ws-${WS}`, "creds"))).toEqual([]);

		const second = turn({ prompt: "@@say two", credentials: bundle, chatId: "cht_resume", resume: id });
		await until(() => second.ended !== null, 10_000);
		expect(sessionOf(second.chunks)).toBe(id);
		expect(second.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });

		// A session the box has no transcript of (a new runner, a wiped box): the CLI says so, and the turn runs again
		// once as a new session, with nothing of the failed attempt in the chat.
		const missing = turn({ prompt: "@@say three", credentials: bundle, chatId: "cht_resume", resume: "fake-gone" });
		await until(() => missing.ended !== null, 10_000);
		expect(missing.chunks.some((e) => e.type === "error")).toBe(false);
		expect(sessionOf(missing.chunks)).not.toBe("fake-gone");
		expect(text(missing.chunks)).toBe("three");
		expect(missing.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
	});

	test("a CLI says a session is missing the way the captured CLIs do", () => {
		const fixture = (name: string) => readFileSync(join(import.meta.dir, "adapters", "__fixtures__", name), "utf8");
		expect(fixture("claude-resume-missing.jsonl").split("\n").some((line) => ADAPTERS.claude.sessionMissing!(line))).toBe(true);
		expect(ADAPTERS.claude.sessionMissing!(fixture("claude-resume-missing.stderr"))).toBe(true);
		expect(ADAPTERS.codex.sessionMissing!(fixture("codex-resume-missing.stderr"))).toBe(true);
		expect(ADAPTERS.claude.sessionMissing!("Error: something else")).toBe(false);
	});

	test("an agent terminal session: typed prompts and chat messages reach the CLI, its transcript comes back, and the chat carries it on", async () => {
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "fake-oauth-token" }));
		const bundle = Buffer.from(Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]).stdout).toString("base64");
		const screen = (chunks: { type: string; data?: string }[]) => chunks.filter((c) => c.type === "output").map((c) => Buffer.from(c.data!, "base64").toString()).join("");
		const of = <T extends AgentEvent["type"]>(events: AgentEvent[], type: T) => events.filter((e): e is Extract<AgentEvent, { type: T }> => e.type === type);

		const session = openStream<AgentEvent>("agent.terminal", { workspaceId: WS, turnId: "tterm1", provider: "fake", credentials: bundle, chatId: "cht_term", terminalId: "agent-cht_term", cols: 100, rows: 30 });
		await until(() => t.runner.ptys.get("agent-cht_term") !== undefined, 15_000, "terminal registered");
		const view = openStream<{ type: string; data?: string }>("pty.open", { workspaceId: WS, terminalId: "agent-cht_term", cols: 100, rows: 30 });
		await until(() => screen(view.chunks).includes("fake-agent (session"), 10_000, "TUI shown");

		// Typed in the terminal: the prompt and the answer come back from the transcript.
		view.send({ type: "input", data: "hello there\r" });
		await until(() => of(session.chunks, "turn_end").length === 1, 10_000, "first answer");
		expect(of(session.chunks, "terminal_input").map((e) => e.text)).toEqual(["hello there"]);
		expect(of(session.chunks, "message").map((e) => e.text)).toEqual(["Echo: hello there"]);
		const id = of(session.chunks, "session")[0]!.id;

		// A chat message is typed in as one paste: answered, and not reported back as the person's own prompt.
		session.send({ type: "user_message", text: "from the chat\nsecond line" });
		await until(() => of(session.chunks, "turn_end").length === 2, 10_000, "second answer");
		expect(of(session.chunks, "terminal_input")).toHaveLength(1);
		expect(of(session.chunks, "message").at(-1)!.text).toBe("Echo: from the chat\nsecond line");
		expect(screen(view.chunks)).toContain("Echo: from the chat");

		// Someone watching sees it, and what they type goes nowhere.
		const watcher = openStream<{ type: string; data?: string }>("pty.open", { workspaceId: WS, terminalId: "agent-cht_term", cols: 100, rows: 30, watch: true });
		await until(() => screen(watcher.chunks).includes("Echo: hello there"), 5_000, "replayed to the watcher");
		watcher.send({ type: "input", data: "sneaky\r" });

		// Ctrl+C twice: the CLI exits, the session is done, refreshed credentials came back and the directory is gone.
		view.send({ type: "input", data: "\x03" });
		view.send({ type: "input", data: "\x03" });
		await until(() => session.ended !== null, 15_000, "session end");
		expect(of(session.chunks, "terminal_input").map((e) => e.text)).toEqual(["hello there"]);
		expect(session.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		expect(session.chunks.some((e) => e.type === "credentials")).toBe(true);
		expect(readdirSync(join(t.dataDir, "run", `ws-${WS}`, "creds"))).toEqual([]);
		expect(t.runner.ptys.get("agent-cht_term")).toBeUndefined();
		// An ended agent terminal is never replaced by a shell.
		const late = openStream<{ type: string; message?: string }>("pty.open", { workspaceId: WS, terminalId: "agent-cht_term", cols: 100, rows: 30 });
		await until(() => late.ended !== null, 5_000);
		expect(late.chunks).toContainEqual({ type: "system", message: "This agent session has ended. Open it again from the chat." });

		// The next chat message resumes the same session, and the agent knows what was typed in the terminal.
		const next = turn({ prompt: "@@recall", credentials: bundle, chatId: "cht_term", resume: id });
		await until(() => next.ended !== null, 10_000);
		expect(of(next.chunks, "session")[0]!.id).toBe(id);
		expect(text(next.chunks)).toBe("Recalled: hello there | from the chat\nsecond line");

		// Opening the terminal again resumes it too: its transcript is followed from where it is.
		const again = openStream<AgentEvent>("agent.terminal", { workspaceId: WS, turnId: "tterm2", provider: "fake", credentials: bundle, chatId: "cht_term", terminalId: "agent-cht_term", cols: 100, rows: 30, resume: id });
		await until(() => t.runner.ptys.get("agent-cht_term") !== undefined, 15_000, "terminal registered again");
		again.send({ type: "user_message", text: "back again" });
		await until(() => of(again.chunks, "turn_end").length === 1, 10_000, "answer after resume");
		expect(of(again.chunks, "message").map((e) => e.text)).toEqual(["Echo: back again"]);
		expect(of(again.chunks, "terminal_input")).toEqual([]);
		again.send({ type: "close" });
		await until(() => again.ended !== null, 15_000, "closed");
		expect(again.chunks.at(-1)).toMatchObject({ type: "done", cancelled: true });
	});

	test("GitHub access is in the turn's environment only: git gets the token and gh does not, no file and no chat line has it", async () => {
		const token = "ghu_turnOnlyToken0123456789abcdef";
		const script = [
			// What `gh` and git's askpass see, and the raw token printed on purpose.
			// askpass answers git's prompts for the host the token is for (`YARD_GIT_HOST`), and nothing for another.
			`@@run test -z "$GH_TOKEN" && test -z "$GITHUB_TOKEN" && test -n "$GH_CONFIG_DIR" && test "$YARD_GIT_HOST" = github.com && echo "SET-\${#YARD_GIT_TOKEN} user=$("$GIT_ASKPASS" "Username for 'https://github.com': ")"`,
			`@@run test "$("$GIT_ASKPASS" "Password for 'https://x-access-token@github.com': ")" = "$YARD_GIT_TOKEN" && test -z "$("$GIT_ASKPASS" "Password for 'https://evil.example': ")" && echo ask-ok`,
			"@@run echo leaked=$YARD_GIT_TOKEN",
			"@@say ok",
		].join("\n");
		const s = turn({ prompt: script, github: { token, host: "github.com" } });
		await until(() => s.ended !== null, 10_000);
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		const said = JSON.stringify(s.chunks);
		expect(said).toContain(`SET-${token.length} user=x-access-token`);
		expect(said).toContain("ask-ok");
		// Printed by a command, it still does not reach the chat.
		expect(said).toContain("leaked=[redacted]");
		expect(said).not.toContain(token);
		// Nothing of it is left in the workspace home or the runner's own directory.
		expect(Bun.spawnSync(["grep", "-rl", token, home, t.dataDir]).stdout.toString()).toBe("");

		// The next turn, without it, has none: it was this process's environment, not the box's.
		const next = turn({ prompt: '@@run echo "GH=[${GH_TOKEN:-none}] ASKPASS=[${GIT_ASKPASS:-none}]"\n@@say ok' });
		await until(() => next.ended !== null, 10_000);
		expect(JSON.stringify(next.chunks)).toContain("GH=[none] ASKPASS=[none]");
	});

	test("refreshed tokens go back over an acknowledged call while the turn still runs; with the link down they wait for it", async () => {
		const dir = mkdtempSync(join(tmpdir(), "creds-"));
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ token: "fake-oauth-token" }));
		const bundle = Buffer.from(Bun.spawnSync(["tar", "-czf", "-", "-C", dir, "."]).stdout).toString("base64");
		const sha = (b: string) => createHash("sha256").update(b).digest("hex");
		const calls: { accountId: string; turnId?: string; from: string; bundle: string }[] = [];
		const up: ApiChannel = {
			call: (async (method: string, params: (typeof calls)[number]) => {
				if (method !== "agent.credentials") throw new RpcError("unknown_method");
				calls.push(params);
				return { saved: true };
			}) as ApiChannel["call"],
			emit: () => {},
		};
		const down: ApiChannel = { call: () => Promise.reject(new RpcError("link_closed", "not connected")), emit: () => {} };
		const before = t.runner.api;
		try {
			t.runner.api = up;
			// The fake CLI refreshes as it starts, then works on: the refresh is back long before the turn ends.
			const s = turn({ prompt: "@@signedin\n@@sleep 4000\n@@say ok", credentials: bundle, accountId: "agt_1", turnId: "tback" });
			await until(() => calls.length > 0, 8000, "the refresh to come back mid-turn");
			expect(s.ended).toBeNull();
			expect(calls[0]).toMatchObject({ accountId: "agt_1", turnId: "tback", from: sha(bundle) });
			await until(() => s.ended !== null, 10_000);
			// Delivered and acknowledged: the stream does not carry it as well, and nothing changed since.
			expect(s.chunks.some((e) => e.type === "credentials")).toBe(false);
			expect(calls.every((c) => c.from === sha(bundle) || calls.some((d) => sha(d.bundle) === c.from))).toBe(true);

			// The link is down when the CLI refreshes: the bundle waits (in memory) and goes out once it is back.
			t.runner.api = down;
			calls.length = 0;
			const offline = turn({ prompt: "@@signedin\n@@say ok", credentials: bundle, accountId: "agt_1", turnId: "toffline" });
			await until(() => offline.ended !== null, 10_000);
			expect(t.runner.credentialReturns.pending).toBe(1);
			t.runner.api = up;
			t.runner.credentialReturns.flush();
			await until(() => calls.length === 1, 3000, "the waiting bundle to go out");
			expect(calls[0]).toMatchObject({ accountId: "agt_1", turnId: "toffline", from: sha(bundle) });
			expect(t.runner.credentialReturns.pending).toBe(0);
		} finally {
			t.runner.api = before;
		}
	}, 30_000);
});

describe("background work", () => {
	const reports: { turnId: string; processes: { id: string; command: string; state: string; stoppedBy?: string }[] }[] = [];
	let before: ApiChannel;
	beforeAll(() => {
		before = t.runner.api;
		t.runner.api = { call: before.call, emit: (name, payload) => void (name === "agent.background" && reports.push(payload as (typeof reports)[number])) };
	});
	afterAll(() => {
		t.runner.api = before;
	});
	const box = () => t.runner.boxes.spec((t.runner as unknown as { account(id: string): Parameters<Runner["boxes"]["spec"]>[0] }).account(WS), null);
	/** Whether the `sleep <seconds>` a turn started in the background (or its `sh -c`) runs on the machine. */
	const running = (seconds: string) => Bun.spawnSync(["ps", "-eo", "args="], { stdout: "pipe" }).stdout.toString().split("\n").some((line) => [`sleep ${seconds}`, `sh -c sleep ${seconds}`].includes(line.trim()));
	const ended = async (s: ReturnType<typeof turn>) => {
		await until(() => s.ended !== null, 15_000, "turn end");
		return s.chunks.at(-1) as Extract<AgentEvent, { type: "done" }>;
	};

	test("a process the turn leaves running is on `done`, and the watcher reports it once it exited", async () => {
		const turnId = "tbg_exits";
		const startedAt = Date.now();
		const done = await ended(turn({ turnId, prompt: "@@bg sleep 2.1\n@@say It runs in the background." }));
		expect(done).toMatchObject({ type: "done", code: 0 });
		expect(done.background).toHaveLength(1);
		const [left] = done.background!;
		expect(left).toMatchObject({ state: "running" });
		expect(left!.id).toBe(`${turnId}:${left!.pid}`);
		expect(left!.command).toContain("sleep 2.1");
		expect(Date.parse(left!.startedAt)).toBeGreaterThanOrEqual(startedAt - 2_000);
		expect(Date.parse(left!.startedAt)).toBeLessThanOrEqual(Date.now());
		await until(() => reports.some((r) => r.turnId === turnId && r.processes.every((p) => p.state === "exited")), 15_000, "the exit reported");
		expect(reports.filter((r) => r.turnId === turnId).at(-1)!.processes).toEqual([expect.objectContaining({ id: left!.id, state: "exited", endedAt: expect.any(String) })]);
		expect(running("2.1")).toBe(false);
	}, 30_000);

	test("a server the turn leaves running is named with the ports it listens on", async () => {
		const turnId = "tbg_serves";
		const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const port = listener.port;
		listener.stop(true);
		const done = await ended(turn({ turnId, prompt: `@@bg python3 -m http.server ${port} --bind 127.0.0.1\n@@sleep 1500\n@@say It serves.` }));
		const [left] = done.background ?? [];
		expect(left).toMatchObject({ state: "running" });
		try {
			// Named on `done` when it listened by then, else by the watcher once it does.
			const ports = () => (left!.ports?.length ? left!.ports : reports.filter((r) => r.turnId === turnId).flatMap((r) => r.processes.filter((p) => p.id === left!.id).map((p) => (p as { ports?: number[] }).ports ?? [])).at(-1));
			await until(() => (ports() ?? []).includes(port), 15_000, "the server's port");
			expect(ports()).toEqual([port]);
		} finally {
			// The server and the shell that started it.
			Bun.spawnSync(["pkill", "-f", `http.server ${port}`]);
		}
		await until(() => reports.some((r) => r.turnId === turnId && r.processes.every((p) => p.state === "exited")), 15_000, "the exit reported");
	}, 30_000);

	test("a turn kept open only for CLI shells that all serve a port ends, and leaves the servers running", async () => {
		const turnId = "tbg_shell_serves";
		const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const port = listener.port;
		listener.stop(true);
		const s = turn({ turnId, prompt: `@@bgshell python3 -m http.server ${port} --bind 127.0.0.1\n@@say It serves.` });
		try {
			// Without servers it would stay open for the shells for hours (the 6 h cap); a server is not waited for.
			await until(() => s.ended !== null, 20_000, "the turn to end");
			const done = s.chunks.at(-1) as Extract<AgentEvent, { type: "done" }>;
			expect(done).toMatchObject({ type: "done", code: 0 });
			expect(done.background).toEqual([expect.objectContaining({ state: "running", ports: [port] })]);
			expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
		} finally {
			Bun.spawnSync(["pkill", "-f", `http.server ${port}`]);
		}
	}, 30_000);

	test("a CLI shell that serves nothing keeps the turn open", async () => {
		const s = turn({ turnId: "tbg_shell_waits", prompt: "@@bgshell sleep 8.5\n@@say It runs." });
		await Bun.sleep(7_000);
		expect(s.ended).toBeNull();
		await until(() => s.ended !== null, 15_000, "the turn to end with its shell");
		expect((s.chunks.at(-1) as Extract<AgentEvent, { type: "done" }>).background ?? []).toEqual([]);
	}, 30_000);

	test("a cancelled turn leaves none of its processes running", async () => {
		const s = turn({ prompt: "@@bg sleep 31.5\n@@sleep 20000" });
		await until(() => running("31.5"), 10_000, "the background process");
		s.send({ type: "cancel" });
		const done = await ended(s);
		expect(done).toMatchObject({ code: 130, cancelled: true });
		expect(done.background).toBeUndefined();
		expect(running("31.5")).toBe(false);
	}, 30_000);

	test("a new turn stops what earlier sessions left, except the work it collects; one process can be stopped by itself", async () => {
		await ended(turn({ turnId: "tbg_kept", prompt: "@@bg sleep 41.5\n@@bg sleep 41.6" }));
		// Another chat's work is kept by the API passing it along, as here.
		await ended(turn({ turnId: "tbg_left", prompt: "@@bg sleep 42.5", keepBackground: ["tbg_kept"] }));
		expect(running("41.5") && running("41.6") && running("42.5")).toBe(true);

		const next = turn({ prompt: "@@say Fresh start.", keepBackground: ["tbg_kept"] });
		const done = await ended(next);
		expect(done.background).toBeUndefined();
		const cleanup = next.chunks.find((e) => e.type === "cleanup") as Extract<AgentEvent, { type: "cleanup" }>;
		expect(cleanup.stopped).toHaveLength(1);
		expect(cleanup.stopped[0]!.command).toContain("sleep 42.5");
		// Before the agent started.
		expect(next.chunks.indexOf(cleanup)).toBeLessThan(next.chunks.findIndex((e) => e.type === "session"));
		expect(running("42.5")).toBe(false);
		expect(running("41.5") && running("41.6")).toBe(true);
		await until(() => reports.some((r) => r.turnId === "tbg_left" && r.processes.every((p) => p.state === "stopped" && p.stoppedBy === "Yard")), 10_000, "the stop reported");

		// One of the kept turn's processes, by pid: only a pid that still carries the turn's tags.
		const target = (await listTurnProcesses(t.runner.driver, box(), "tbg_kept")).find((p) => p.args.includes("41.5"))!;
		await expect(t.call("agent.background.stop", { workspaceId: WS, turnId: "tbg_left", pid: target.pid })).rejects.toThrow(/no longer running/);
		expect(await t.call("agent.background.stop", { workspaceId: WS, turnId: "tbg_kept", pid: target.pid, by: "Alex Kim" })).toMatchObject({ stopped: expect.any(Number) });
		expect(running("41.5")).toBe(false);
		expect(running("41.6")).toBe(true);

		// Nothing kept: the rest goes too.
		const last = turn({ prompt: "@@say Again." });
		await ended(last);
		expect((last.chunks.find((e) => e.type === "cleanup") as Extract<AgentEvent, { type: "cleanup" }>).stopped.map((p) => p.command)).toEqual([expect.stringContaining("sleep 41.6")]);
		expect(running("41.6")).toBe(false);
		await until(() => !t.runner.background.turnsIn(box()).length, 10_000, "nothing watched");
		const final = reports.filter((r) => r.turnId === "tbg_kept").at(-1)!.processes;
		expect(final.find((p) => p.command.includes("41.5"))).toMatchObject({ state: "stopped", stoppedBy: "Alex Kim" });
		expect(final.find((p) => p.command.includes("41.6"))).toMatchObject({ state: "stopped", stoppedBy: "Yard" });
	}, 60_000);

	test("a check started with `yard run` is never a leftover: a turn carrying on keeps it, and so does a fresh one; the rest is stopped", async () => {
		// A stand-in for the box's `yard run`: the command line is what matters (`withoutYardRun`), and it waits for its command.
		const dir = mkdtempSync(join(tmpdir(), "yard-run-"));
		writeFileSync(join(dir, "yard.ts"), 'const dash = process.argv.indexOf("--");\nawait Bun.spawn(process.argv.slice(dash + 1), { stdio: ["ignore", "ignore", "ignore"] }).exited;\n');
		const cut = turn({ turnId: "tbg_cut", prompt: `@@bg bun ${join(dir, "yard.ts")} run -- sleep 43.5\n@@bg sleep 43.6\n@@sleep 20000` });
		await until(() => running("43.5") && running("43.6"), 10_000, "the check and the other process");
		// The link drops; the API carries the turn on with a new one.
		cut.drop();
		const next = turn({ prompt: "@@say Carrying on.", supersedes: "tbg_cut" });
		// The cut-off turn's stream is gone, so its end is not seen here: the new one starts once it has ended.
		await ended(next);
		expect(running("43.6")).toBe(false);
		expect(running("43.5")).toBe(true);

		// A turn that does not carry it on leaves it running too: it ends by itself, by its time-out, or by a person's stop.
		const fresh = turn({ prompt: "@@say Fresh start." });
		await ended(fresh);
		expect(fresh.chunks.find((e) => e.type === "cleanup")).toBeUndefined();
		expect(running("43.5")).toBe(true);
		const check = (await listTurnProcesses(t.runner.driver, box(), "tbg_cut")).find((p) => p.args.includes("run -- sleep 43.5"))!;
		expect(await t.call("agent.background.stop", { workspaceId: WS, turnId: "tbg_cut", pid: check.pid, by: "Alex Kim" })).toMatchObject({ stopped: expect.any(Number) });
		await until(() => !running("43.5"), 10_000, "the check stopped");
	}, 60_000);
});

describe("load gate", () => {
	const WS2 = "ws_agent2000000000000000000000";
	const order: string[] = [];
	const started = (s: { chunks: AgentEvent[] }) => s.chunks.some((e) => e.type === "started");
	const done = (s: { ended: number | null }) => s.ended !== null;

	beforeAll(async () => {
		await t.call("workspace.provision", { workspaceId: WS2, orgId: "org_x" });
	});

	test("the monitor smooths spikes, waits before holding turns, and only lets go below the hysteresis line", () => {
		let now = 0;
		let sample: LoadSample = { cpuPercent: 20, memPercent: 30 };
		const states: string[] = [];
		const m = new LoadMonitor({ read: () => sample, now: () => now });
		m.onChange((r) => states.push(r.state));
		const run = (ms: number, s: LoadSample) => {
			sample = s;
			for (const end = now + ms; now < end; ) {
				now += 1000;
				m.tick();
			}
		};
		run(30_000, { cpuPercent: 20, memPercent: 30 });
		// A 14 s spike to 100% CPU does nothing.
		run(14_000, { cpuPercent: 100, memPercent: 30 });
		expect(m.state).toBe("ok");
		run(30_000, { cpuPercent: 20, memPercent: 30 });
		// Sustained, it does; just over the threshold is `pressured`.
		run(40_000, { cpuPercent: 92, memPercent: 30 });
		expect(m.state).toBe("pressured");
		// Below the threshold but above threshold - hysteresis (80): still held.
		run(60_000, { cpuPercent: 85, memPercent: 30 });
		expect(m.state).toBe("pressured");
		run(60_000, { cpuPercent: 70, memPercent: 30 });
		expect(m.state).toBe("ok");
		// Memory alone counts, and well over the line is critical.
		run(60_000, { cpuPercent: 10, memPercent: 99 });
		expect(m.state).toBe("critical");
		// New thresholds apply at once.
		m.setPolicy({ ...DEFAULT_LOAD_POLICY, memoryThreshold: 100, hysteresis: 0 });
		run(5_000, { cpuPercent: 10, memPercent: 99 });
		expect(m.state).toBe("ok");
		expect(states).toEqual(["pressured", "ok", "critical", "ok"]);
	});

	test("usage limits are told apart from other errors, with the reset time when the CLI gives one", () => {
		const now = Date.parse("2026-10-05T12:00:00Z");
		expect(usageLimitOf("Claude AI usage limit reached|1791460800")).toEqual({ resetsAt: new Date(1791460800 * 1000).toISOString() });
		expect(usageLimitOf("You've hit your usage limit. Upgrade to Pro or try again in 2 hours 5 minutes.", now)).toEqual({ resetsAt: new Date(now + 125 * 60_000).toISOString() });
		expect(usageLimitOf("5-hour limit reached ∙ resets 3pm")).toEqual({});
		expect(usageLimitOf("Invalid API key · Please run /login")).toBeNull();
		expect(usageLimitOf("The tests do not pass.")).toBeNull();
	});

	test("under load new turns wait, running ones finish, and they start again in order once load is down", async () => {
		await t.call("runner.setConcurrency", { agentConcurrency: 3 });
		const running = turn({ prompt: "@@say running\n@@sleep 400\n@@say still" });
		await until(() => started(running), 5000, "first turn started");
		t.runner.load.force({ cpuPercent: 95, memPercent: 20 });
		expect(t.runner.load.state).toBe("critical");

		const ensured: string[] = [];
		const ensure = t.runner.boxes.ensure.bind(t.runner.boxes);
		t.runner.boxes.ensure = (spec, restart) => {
			ensured.push(spec.id);
			return ensure(spec, restart);
		};
		try {
			const queued = turn({ prompt: "@@say later" });
			await until(() => queued.chunks.some((e) => e.type === "queued"), 5000, "queued for load");
			expect(queued.chunks[0]).toEqual({ type: "queued", position: 1, reason: "load", cpuPercent: 95, memPercent: 20 });
			// The turn already running carries on to the end.
			await until(() => done(running), 10_000, "running turn finished");
			expect(text(running.chunks)).toBe("running\nstill");
			// Waiting, it started no box.
			await new Promise((r) => setTimeout(r, 300));
			expect(started(queued)).toBe(false);
			expect(ensured).toEqual([]);

			// Memory alone holds turns too; CPU back down below the threshold but above the hysteresis line still holds.
			t.runner.load.force({ cpuPercent: 10, memPercent: 93 });
			expect(t.runner.load.state).not.toBe("ok");
			t.runner.load.force({ cpuPercent: 85, memPercent: 20 });
			expect(t.runner.load.state).not.toBe("ok");
			await new Promise((r) => setTimeout(r, 300));
			expect(started(queued)).toBe(false);

			t.runner.load.force({ cpuPercent: 40, memPercent: 20 });
			expect(t.runner.load.state).toBe("ok");
			await until(() => done(queued), 10_000, "queued turn ran");
			expect(text(queued.chunks)).toBe("later");
			expect(ensured.length).toBeGreaterThan(0);
		} finally {
			t.runner.boxes.ensure = ensure;
			t.runner.load.force(null);
			t.runner.load.force({ cpuPercent: 0, memPercent: 0 });
		}
	});

	test("chat turns go first, and one workspace's backlog does not starve another; none is lost", async () => {
		await t.call("runner.setConcurrency", { agentConcurrency: 1 });
		t.runner.load.force({ cpuPercent: 99, memPercent: 20 });
		order.length = 0;
		const make = (ws: string, name: string, mode: string) => {
			const s = openStream<AgentEvent>("agent.turn", { workspaceId: ws, turnId: `t-${name}`, provider: "fake", mode, prompt: `@@say ${name}` });
			const write = s.chunks.push.bind(s.chunks);
			s.chunks.push = (...events: AgentEvent[]) => {
				if (events.some((e) => e.type === "started")) order.push(name);
				return write(...events);
			};
			return s;
		};
		// One workspace queues a backlog of project work first; the other workspace's work and a chat come later.
		const all = [make(WS, "a1", "implement"), make(WS, "a2", "implement"), make(WS, "a3", "implement"), make(WS2, "b1", "implement"), make(WS2, "b2", "implement"), make(WS, "chat", "chat")];
		await until(() => all.every((s) => s.chunks.some((e) => e.type === "queued")), 5000, "all queued");
		const positions = Object.fromEntries(all.map((s, i) => [["a1", "a2", "a3", "b1", "b2", "chat"][i], (s.chunks.at(-1) as { position: number }).position]));
		expect(positions.chat).toBe(1);

		t.runner.load.force({ cpuPercent: 30, memPercent: 20 });
		await until(() => all.every(done), 20_000, "every queued turn ran");
		expect(order).toEqual(["chat", "b1", "a1", "b2", "a2", "a3"]);
		expect(all.every((s) => s.chunks.filter((e) => e.type === "done").length === 1)).toBe(true);
		await t.call("runner.setConcurrency", { agentConcurrency: null });
	});

	test("Start now runs a turn held for load; a turn that waits longer than the limit fails with a clear message", async () => {
		t.runner.load.force({ cpuPercent: 99, memPercent: 20 });
		try {
			const forced = turn({ prompt: "@@say forced" });
			await until(() => forced.chunks.some((e) => e.type === "queued"), 5000);
			forced.send({ type: "start" });
			await until(() => done(forced), 10_000, "started on request");
			expect(text(forced.chunks)).toBe("forced");

			t.runner.turns.setMaxQueueWait(0.005);
			const expired = turn({ prompt: "@@say never" });
			await until(() => done(expired), 5000, "gave up waiting");
			expect(expired.chunks.find((e) => e.type === "error")).toMatchObject({ message: expect.stringContaining("waited 1 minute in the computer's queue") });
			expect(started(expired)).toBe(false);
		} finally {
			t.runner.turns.setMaxQueueWait(null);
			t.runner.load.force({ cpuPercent: 0, memPercent: 0 });
		}
	});

	test("idle boxes paused at critical start again once load is back; a box a person stopped never does", async () => {
		const boxes = t.runner.boxes;
		const statuses: { id: string; running: boolean; paused?: boolean; restarted?: boolean; stoppedBy?: string | null }[] = [];
		const onStatus = boxes.onStatus;
		boxes.onStatus = (spec, running, info) => statuses.push({ id: spec.id, running, ...info });
		boxes.pauseGraceMs = 0;
		const spec = boxes.spec(t.runner.accounts.lookup(WS2)!, null);
		try {
			await boxes.ensure(spec);
			await boxes.balance("critical", { autoPauseIdleBoxes: false }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(true);

			// One box per reading, the one idle longest first: the other workspace's box, used earlier, goes before this one.
			const other = boxes.spec(t.runner.accounts.lookup(WS)!, null).id;
			await boxes.balance("critical", { autoPauseIdleBoxes: true }, 0);
			expect(statuses.map((x) => x.id)).toEqual([other]);
			expect(await boxes.driver.running(spec.id)).toBe(true);
			await boxes.balance("critical", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(false);
			expect(boxes.stoppedBy(spec.id)).toBe("system");
			expect(statuses.at(-1)).toMatchObject({ id: spec.id, running: false, stoppedBy: "system", paused: true });

			// Not while turns wait: they come first.
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 2);
			expect(await boxes.driver.running(spec.id)).toBe(false);
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 0);
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(other)).toBe(true);
			expect(await boxes.driver.running(spec.id)).toBe(true);
			expect(boxes.stoppedBy(spec.id)).toBeNull();
			expect(statuses.filter((x) => x.running)).toEqual([expect.objectContaining({ running: true, restarted: true }), expect.objectContaining({ running: true, restarted: true })]);

			// A person stops it: no load cycle brings it back, and a later system stop does not turn it into the runner's.
			await t.call("box.stop", { workspaceId: WS2, by: "user" });
			expect(boxes.stoppedBy(spec.id)).toBe("user");
			await boxes.stop(spec.id, { by: "system", paused: true });
			expect(boxes.stoppedBy(spec.id)).toBe("user");
			await boxes.balance("critical", { autoPauseIdleBoxes: true }, 0);
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(false);
			// A project's Stop while its box is paused keeps it down; a running box is left alone.
			await boxes.ensure(spec);
			await boxes.stop(spec.id, { by: "system", paused: true });
			await t.call("box.userStopped", { workspaceId: WS2 });
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(false);
			await boxes.ensure(spec);
			await t.call("box.userStopped", { workspaceId: WS2 });
			expect(await boxes.driver.running(spec.id)).toBe(true);
			expect(boxes.stoppedBy(spec.id)).toBeNull();
			// Stopping a workspace's runtime counts as a person's stop too.
			await boxes.ensure(spec);
			await t.call("workspace.stopBoxes", { workspaceId: WS2, force: true, by: "user" });
			await boxes.balance("ok", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(false);
			// Its next turn starts it, as it always did.
			const next = openStream<AgentEvent>("agent.turn", { workspaceId: WS2, turnId: "t-after-stop", provider: "fake", prompt: "@@say back" });
			await until(() => done(next), 10_000);
			expect(text(next.chunks)).toBe("back");
			expect(boxes.stoppedBy(spec.id)).toBeNull();
		} finally {
			boxes.onStatus = onStatus;
			boxes.pauseGraceMs = 60_000;
		}
	});
});

describe("agent sign-in", () => {
	test("a box with a live `yard run` check is neither paused under load nor stopped as idle", async () => {
		const boxes = t.runner.boxes;
		const spec = boxes.spec(t.runner.accounts.lookup(WS)!, null);
		// A stand-in for the box's `yard run`: the command line is what matters, and it waits for its command.
		const dir = mkdtempSync(join(tmpdir(), "yard-run-"));
		writeFileSync(join(dir, "yard.ts"), 'const dash = process.argv.indexOf("--");\nawait Bun.spawn(process.argv.slice(dash + 1), { stdio: ["ignore", "ignore", "ignore"] }).exited;\n');
		const started = turn({ turnId: "tbg_check", prompt: `@@bg bun ${join(dir, "yard.ts")} run -- sleep 47.5\n@@say Started.` });
		await until(() => started.ended !== null, 15_000, "turn end");
		const live = () => listTurnProcesses(t.runner.driver, spec, "tbg_check");
		await until(async () => (await live()).some((p) => p.args.includes("sleep 47.5")), 10_000, "the check");
		const grace = boxes.pauseGraceMs;
		boxes.pauseGraceMs = 0;
		try {
			for (let i = 0; i < 3; i++) await boxes.balance("critical", { autoPauseIdleBoxes: true }, 0);
			expect(await boxes.driver.running(spec.id)).toBe(true);
			// Past the idle time (an hour from now): still running, and looked at again a full idle period later.
			await boxes.sweepIdle(Date.now() + 3_600_000);
			expect(await boxes.driver.running(spec.id)).toBe(true);
			expect((await live()).some((p) => p.args.includes("sleep 47.5"))).toBe(true);
		} finally {
			boxes.pauseGraceMs = grace;
			const check = (await live()).find((p) => p.args.includes("run -- sleep 47.5"));
			if (check) await t.call("agent.background.stop", { workspaceId: WS, turnId: "tbg_check", pid: check.pid, by: "Alex Kim" });
			await until(async () => !(await live()).length, 10_000, "the check stopped");
		}
	}, 60_000);

	test("the URL is extracted, a wrong code can be retried, the right one yields a credential bundle and leaves nothing behind", async () => {
		const s = openStream<AgentLoginEvent>("agent.login", { loginId: "login1", provider: "fake" });
		await s.opened;
		await until(() => s.chunks.some((e) => e.type === "url"), 8000, "url");
		expect(s.chunks.find((e) => e.type === "url")).toEqual({ type: "url", url: "https://claude.ai/oauth/authorize?code=true&client_id=fake&state=xyz" });

		s.send({ type: "code", code: "wrong-code" });
		await until(() => s.chunks.some((e) => e.type === "verifying"), 3000);
		await Bun.sleep(200);
		expect(s.chunks.some((e) => e.type === "authorized")).toBe(false);

		s.send({ type: "code", code: "letmein" });
		await until(() => s.ended !== null, 8000, "login end");
		const authorized = s.chunks.find((e) => e.type === "authorized") as { bundle: string };
		const out = mkdtempSync(join(tmpdir(), "login-out-"));
		writeFileSync(join(out, "b.tgz"), Buffer.from(authorized.bundle, "base64"));
		Bun.spawnSync(["tar", "-xzf", join(out, "b.tgz"), "-C", out]);
		expect(JSON.parse(readFileSync(join(out, "credentials.json"), "utf8")).token).toBe("fake-oauth-token");

		const sandboxCreds = join(t.dataDir, "run", "ws-ws_agentlogin", "creds");
		expect(existsSync(sandboxCreds) ? readdirSync(sandboxCreds) : []).toEqual([]);
	});

	test("an attempt outlives a dropped link: a new stream picks it up, is told the URL again, and finishes it", async () => {
		const first = openStream<AgentLoginEvent>("agent.login", { loginId: "login3", provider: "fake" });
		await first.opened;
		await until(() => first.chunks.some((e) => e.type === "url"), 8000, "url");
		// The link drops (no cancel): the CLI keeps waiting for its code.
		first.drop();
		await Bun.sleep(300);
		expect(t.runner.logins.size).toBe(1);

		const again = openStream<AgentLoginEvent>("agent.login", { loginId: "login3", provider: "fake", resume: true });
		await again.opened;
		expect(again.chunks[0]).toEqual({ type: "url", url: "https://claude.ai/oauth/authorize?code=true&client_id=fake&state=xyz" });
		again.send({ type: "code", code: "letmein" });
		await until(() => again.ended !== null, 8000, "login end");
		expect(again.chunks.some((e) => e.type === "authorized")).toBe(true);
		expect(first.chunks.some((e) => e.type === "authorized")).toBe(false);
		expect(t.runner.logins.size).toBe(0);

		// A runner that does not have the attempt (it restarted) says so instead of hanging.
		const unknown = openStream<AgentLoginEvent>("agent.login", { loginId: "login-gone", provider: "fake", resume: true });
		await unknown.opened;
		expect(unknown.chunks).toEqual([{ type: "error", message: "The computer restarted during the sign-in. Start again." }]);
		expect(unknown.ended).toBe(0);
	});

	test("a sign-in that finishes while no stream is attached hands its result to the next one", async () => {
		const first = openStream<AgentLoginEvent>("agent.login", { loginId: "login4", provider: "fake" });
		await first.opened;
		await until(() => first.chunks.some((e) => e.type === "url"), 8000, "url");
		first.send({ type: "code", code: "letmein" });
		// The link drops right after the code went in: the CLI finishes on its own.
		first.drop();
		await Bun.sleep(1500);
		const again = openStream<AgentLoginEvent>("agent.login", { loginId: "login4", provider: "fake", resume: true });
		await again.opened;
		await until(() => again.ended !== null, 8000, "login end");
		expect(again.chunks.some((e) => e.type === "authorized")).toBe(true);
		const sandboxCreds = join(t.dataDir, "run", "ws-ws_agentlogin", "creds");
		expect(existsSync(sandboxCreds) ? readdirSync(sandboxCreds) : []).toEqual([]);
	});

	test("cancelling an attempt removes its credential directory", async () => {
		const s = openStream<AgentLoginEvent>("agent.login", { loginId: "login2", provider: "fake" });
		await s.opened;
		await until(() => s.chunks.some((e) => e.type === "url"), 8000);
		s.send({ type: "cancel" });
		await until(() => s.ended !== null, 3000);
		expect(s.chunks.some((e) => e.type === "authorized")).toBe(false);
		const sandboxCreds = join(t.dataDir, "run", "ws-ws_agentlogin", "creds");
		expect(existsSync(sandboxCreds) ? readdirSync(sandboxCreds) : []).toEqual([]);
	});
});

describe("containers", () => {
	const SLUG = "bulk-select";
	let noteId: string;

	test("creating one copies the linked blocks, checks out worktrees on ctr/<slug>, and keeps its own history", async () => {
		const base = mkdtempSync(join(tmpdir(), "yard-remote-"));
		const remote = join(base, "atlas.git");
		const seed = join(base, "seed");
		mkdirSync(remote);
		mkdirSync(seed);
		await git(remote, "init", "--bare", "-q", "-b", "main");
		await git(seed, "init", "-q", "-b", "main");
		writeFileSync(join(seed, "README.md"), "# atlas\n");
		await git(seed, "add", "-A");
		await git(seed, "commit", "-q", "-m", "init");
		await git(seed, "push", "-q", remote, "main");
		await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
		await t.call("repo.ensure", { workspaceId: WS, slug: "design-system", url: `file://${remote}` });

		const ws = await t.runner.docs.open({ workspaceId: WS, container: null });
		const note = addBlock(ws.doc, { type: "note", x: 40, y: 60, by: "Alex" });
		noteId = note.id;
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\nSelect many assets.\n", "user");
		const link = addBlock(ws.doc, { type: "link", x: 300, y: 60, title: "Support thread", url: "https://support.northport.dev/t/4471" });
		await t.call("fs.write", { root: { workspaceId: WS, scope: "workspace" }, path: "uploads/sketch.png", content: "iVBORw==", encoding: "base64" });
		const image = addBlock(ws.doc, { type: "image", x: 0, y: 0, title: "sketch.png", file: "uploads/sketch.png" });

		const created = await t.call("container.create", {
			workspaceId: WS,
			slug: SLUG,
			repos: [
				{ slug: "atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main" },
				{ slug: "design-system", mode: "readonly", branch: "ctr/bulk-select", base: "origin/main" },
			],
			blockIds: [note.id, link.id, image.id],
			attachments: [],
		});
		expect(created.path).toBe(join(home, SLUG));
		expect(existsSync(join(home, SLUG, "spec.md"))).toBe(true);
		expect(existsSync(join(home, SLUG, "uploads", "sketch.png"))).toBe(true);

		const ctr = await t.runner.docs.open({ workspaceId: WS, container: SLUG });
		const blocks = readBlocks(ctr.doc);
		expect(blocks.map((b) => b.origin).sort()).toEqual([note.id, link.id, image.id].sort());
		expect(fragmentToMarkdown(ctr.doc.getXmlFragment(noteFragmentName(note.id)))).toBe("# Bulk select\n\nSelect many assets.\n");

		const status = await t.call("container.status", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", base: "origin/main" }, { slug: "design-system", base: "origin/main" }] });
		expect(status.repos.find((r) => r.slug === "atlas")).toMatchObject({ branch: "ctr/bulk-select", commits: 0, pushed: false });
		expect(status.repos.find((r) => r.slug === "design-system")!.branch).toBeNull();

		// The container's history tracks its spec and canvas, not the worktrees inside it.
		const root = { workspaceId: WS, scope: "container" as const, container: SLUG };
		await t.call("git.commit", { root, message: "Container created", author: { name: "Yard", email: "yard@localhost" } });
		const tracked = (await t.call("git.files", { root })).files;
		expect(tracked.some((f) => f.startsWith("atlas/") || f.startsWith("design-system/"))).toBe(false);
		expect(tracked).toContain("spec.md");
		// Creating it again changes nothing.
		await t.call("container.create", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", mode: "worktree", branch: "ctr/bulk-select", base: "origin/main" }], blockIds: [note.id], attachments: [] });
		expect(readBlocks((await t.runner.docs.open({ workspaceId: WS, container: SLUG })).doc).length).toBe(3);
	});

	test("the agent implements the spec in the worktree, in the container's box", async () => {
		writeFileSync(join(home, SLUG, "spec.md"), "# Bulk select\n\n## Acceptance criteria\n\n- [ ] Shift-click selects a range\n- [ ] Delete offers Undo\n");
		const s = turn({ container: SLUG, prompt: "<!-- yard:mode=implement -->\nImplement the spec.", author: { name: "Alex Kim", email: "alex@northport.dev" } });
		await until(() => s.ended !== null, 20_000, "implementation");
		expect(s.chunks.at(-1)).toMatchObject({ type: "done", code: 0 });
		const plans = s.chunks.filter((e) => e.type === "todos") as { items: { text: string; status: string }[] }[];
		expect(plans.at(-1)!.items.every((i) => i.status === "completed")).toBe(true);
		expect(plans[0]!.items.map((i) => i.text)).toContain("Shift-click selects a range");

		const status = await t.call("container.status", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", base: "origin/main" }] });
		expect(status.repos[0]).toMatchObject({ commits: 1, dirty: 0, unpushed: 1 });
		expect(status.repos[0]!.additions).toBeGreaterThan(0);
		const log = await t.call("git.log", { root: { workspaceId: WS, scope: "worktree", container: SLUG, repo: "atlas" }, limit: 1 });
		expect(log.commits[0]).toMatchObject({ author: "Alex Kim", email: "alex@northport.dev" });
		// A linked note the agent rewrites is marked as edited only here, so it can be synced back or discarded.
		const edit = turn({ container: SLUG, prompt: `@@write canvas/${noteId}.md\n# Bulk select\n\nRewritten by the agent.\n@@end` });
		await until(() => edit.ended !== null, 20_000, "the edit");
		await until(async () => readBlocks((await t.runner.docs.open({ workspaceId: WS, container: SLUG })).doc).find((b) => b.id === noteId)?.localEdit === true, 5000, "the local edit mark");
		// The agent ticked the criteria in spec.md and the live document followed.
		const ctr = await t.runner.docs.open({ workspaceId: WS, container: SLUG });
		expect(fragmentToMarkdown(ctr.doc.getXmlFragment("spec"))).toContain("- [x] Shift-click selects a range");
	});

	test("container edits stay local until synced back; linking another block brings it in", async () => {
		const ws = await t.runner.docs.open({ workspaceId: WS, container: null });
		const ctr = await t.runner.docs.open({ workspaceId: WS, container: SLUG });
		applyMarkdownToFragment(ctr.doc.getXmlFragment(noteFragmentName(noteId)), "# Bulk select\n\nSelect many assets, with Undo.\n", "user");
		updateBlock(ctr.doc, noteId, { localEdit: true });
		expect(fragmentToMarkdown(ws.doc.getXmlFragment(noteFragmentName(noteId)))).not.toContain("with Undo");

		expect((await t.call("container.copyBlocks", { workspaceId: WS, slug: SLUG, direction: "syncBack", blockIds: [noteId] })).copied).toBe(1);
		expect(fragmentToMarkdown(ws.doc.getXmlFragment(noteFragmentName(noteId)))).toContain("with Undo");
		// The workspace block kept its own place on the canvas.
		expect(readBlocks(ws.doc).find((b) => b.id === noteId)).toMatchObject({ x: 40, y: 60 });
		expect(readBlocks(ctr.doc).find((b) => b.id === noteId)!.localEdit).toBeUndefined();

		const extra = addBlock(ws.doc, { type: "link", x: 0, y: 0, title: "Figma", url: "https://figma.com/file/AL3" });
		expect((await t.call("container.copyBlocks", { workspaceId: WS, slug: SLUG, direction: "link", blockIds: [extra.id] })).copied).toBe(1);
		expect(readBlocks(ctr.doc).find((b) => b.id === extra.id)).toMatchObject({ origin: extra.id, title: "Figma" });
	});

	test("cards linked into a project keep clear of each other, whatever their size", async () => {
		const ws = await t.runner.docs.open({ workspaceId: WS, container: null });
		const long = addBlock(ws.doc, { type: "note", x: 0, y: 0, w: 300, title: "Long" });
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(long.id)), `# Long\n\n${"A line of the note.\n\n".repeat(20)}`, "api");
		const members = [0, 1, 2, 3, 4].map((i) => addBlock(ws.doc, { type: "link", x: 2000 + i * 300, y: 0, title: `Link ${i}`, url: `https://example.com/${i}` }));
		const group = groupBlocks(ws.doc, members.map((b) => b.id), { title: "Workspace UX" })!;
		const wide = addBlock(ws.doc, { type: "note", x: 0, y: 0, w: 520, title: "Wide" });
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(wide.id)), "# Wide\n\nA table and a picture.\n\nMore text.\n", "api");
		// Notes as tall as their text is drawn.
		const overlaps = (blocks: ReturnType<typeof readBlocks>) => {
			const measure = (b: (typeof blocks)[number]) => (b.type === "note" ? noteHeightFor(fragmentToMarkdown(ws.doc.getXmlFragment(noteFragmentName(b.id))), b.w) : undefined);
			const top = blocks.filter((b) => !b.parent).map((b) => ({ id: b.id, ...boxOf(b, measure) }));
			return top.flatMap((a, i) => top.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id}/${b.id}`));
		};

		await t.call("container.create", { workspaceId: WS, slug: "layout", repos: [], blockIds: [long.id, group.id, wide.id], attachments: [] });
		const ctr = await t.runner.docs.open({ workspaceId: WS, container: "layout" });
		expect(readBlocks(ctr.doc).filter((b) => b.parent === group.id)).toHaveLength(5);
		expect(overlaps(readBlocks(ctr.doc))).toEqual([]);
		// The long note is measured by its text, not taken for a short card.
		const placedLong = readBlocks(ctr.doc).find((b) => b.id === long.id)!;
		const below = readBlocks(ctr.doc).filter((b) => !b.parent && b.id !== long.id && b.x < placedLong.x + placedLong.w && placedLong.x < b.x + b.w && b.y > placedLong.y);
		for (const b of below) expect(b.y).toBeGreaterThan(placedLong.y + 400);

		// Linking more into a project that already has cards does not cover them either.
		const more = addBlock(ws.doc, { type: "note", x: 0, y: 0, w: 480, title: "More" });
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(more.id)), `# More\n\n${"Another line.\n\n".repeat(8)}`, "api");
		await t.call("container.copyBlocks", { workspaceId: WS, slug: "layout", direction: "link", blockIds: [more.id] });
		expect(overlaps(readBlocks(ctr.doc))).toEqual([]);
	});

	test("removing a container deletes its worktrees and moves its files to trash", async () => {
		await t.call("container.remove", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", branch: "ctr/bulk-select", deleteBranch: true }, { slug: "design-system", branch: "ctr/bulk-select", deleteBranch: false }] });
		expect(existsSync(join(home, SLUG))).toBe(false);
		expect(readdirSync(join(t.dataDir, "trash")).some((n) => n.includes(SLUG))).toBe(true);
		expect(await git(join(home, "repos", "atlas"), "branch", "--list", "ctr/bulk-select")).toBe("");
		expect(t.call("container.create", { workspaceId: WS, slug: "../evil", repos: [], blockIds: [], attachments: [] })).rejects.toThrow(/invalid container/);
	});
});
