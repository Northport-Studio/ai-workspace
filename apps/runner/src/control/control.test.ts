import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { CONTROL_ERRORS, type ControlLevel, runnerMethods, runnerStreams } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { RpcError } from "../rpc.ts";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";
import { ActivityLog, activityPath } from "./activity.ts";
import { setControlLevel } from "./command.ts";
import { LocalControl } from "./local-control.ts";
import { type ControlState, decide } from "./policy.ts";
import { ControlSocket, controlKeyPath, controlRequest } from "./socket.ts";

const OWNER = { userId: "usr_owner", name: "Alex" };
const OTHER = { userId: "usr_other", name: "Sam" };
const tmp = () => tempDir("yard-control-");

const state = (over: Partial<ControlState> = {}): ControlState => ({ level: "approved", paused: false, approved: new Set(["ws_known"]), blocked: new Set(["ws_gone"]), owner: OWNER, remembered: new Set(), ...over });

/** Settles after a tick: true when the promise resolved, the error when it rejected, "pending" otherwise. */
async function peek(p: Promise<unknown>): Promise<unknown> {
	let out: unknown = "pending";
	p.then(
		() => (out = true),
		(err) => (out = err),
	);
	await Bun.sleep(5);
	return out;
}

describe("the control policy", () => {
	test("`org` lets everything through, as runners did before local control", () => {
		const s = state({ level: "org" });
		for (const [name, params] of [
			["workspace.provision", { workspaceId: "ws_new", orgId: "o" }],
			["pty.open", { workspaceId: "ws_new", terminalId: "t", requestedBy: OTHER }],
			["agent.login", { loginId: "l" }],
			["agent.turn", { workspaceId: "ws_gone", requestedBy: OTHER }],
		] as const)
			expect(decide(name, params, s)).toEqual({ allow: true });
	});

	test("Pause refuses what starts work at every level, and leaves files readable", () => {
		for (const level of ["org", "approved", "ask"] as ControlLevel[]) {
			const s = state({ level, paused: true });
			for (const name of ["agent.turn", "pty.open", "tests.run", "monitor.run", "box.ensure", "container.create", "preview.open"])
				expect(decide(name, { workspaceId: "ws_known", requestedBy: OWNER }, s)).toMatchObject({ allow: false, code: CONTROL_ERRORS.paused });
			for (const name of ["fs.read", "fs.list", "git.status", "workspace.list", "doc.load"]) expect(decide(name, { workspaceId: "ws_known" }, s)).toEqual({ allow: true });
		}
	});

	test("`approved`: a new workspace waits for the owner; an approved one does not; a removed one is refused", () => {
		const s = state();
		for (const name of ["workspace.provision", "workspace.restore", "workspace.unarchive"]) expect(decide(name, { workspaceId: "ws_new", orgId: "o" }, s)).toMatchObject({ ask: "workspace", workspaceId: "ws_new" });
		expect(decide("workspace.provision", { workspaceId: "ws_known", orgId: "o" }, s)).toEqual({ allow: true });
		expect(decide("fs.read", { root: { workspaceId: "ws_gone" } }, s)).toMatchObject({ allow: false, code: CONTROL_ERRORS.blocked });
	});

	test("`approved`: other people's terminals and every agent sign-in ask; the owner's terminals and sign-in terminals do not", () => {
		const s = state();
		expect(decide("pty.open", { workspaceId: "ws_known", terminalId: "t1", requestedBy: OTHER }, s)).toMatchObject({ ask: "terminal" });
		expect(decide("pty.open", { workspaceId: "ws_known", terminalId: "t1" }, s)).toMatchObject({ ask: "terminal" });
		expect(decide("pty.open", { workspaceId: "ws_known", terminalId: "t1", requestedBy: OWNER }, s)).toEqual({ allow: true });
		expect(decide("pty.open", { workspaceId: "ws_known", terminalId: "login-abc", requestedBy: OTHER }, s)).toEqual({ allow: true });
		expect(decide("agent.login", { loginId: "l", requestedBy: OWNER }, s)).toMatchObject({ ask: "agent-login" });
		// Turns and tests of others run without asking at `approved`.
		expect(decide("agent.turn", { workspaceId: "ws_known", requestedBy: OTHER }, s)).toEqual({ allow: true });
		// A terminal the owner allowed for that person in that workspace is not asked again.
		expect(decide("pty.open", { workspaceId: "ws_known", terminalId: "t2", requestedBy: OTHER }, state({ remembered: new Set(["terminal:ws_known:usr_other"]) }))).toEqual({ allow: true });
	});

	test("`ask`: turns and test runs of anyone but the owner wait too", () => {
		const s = state({ level: "ask" });
		expect(decide("agent.turn", { workspaceId: "ws_known", requestedBy: OTHER }, s)).toMatchObject({ ask: "turn" });
		expect(decide("tests.run", { root: { workspaceId: "ws_known" } }, s)).toMatchObject({ ask: "tests" });
		expect(decide("agent.turn", { workspaceId: "ws_known", requestedBy: OWNER }, s)).toEqual({ allow: true });
	});
});

/** A remote run as its prompt shows it (wave 21). */
const PREVIEW = {
	runId: "rrn_1",
	computer: { id: "rnr_1", name: "alex-pc" },
	project: { id: "ctr_1", title: "Windows app" },
	workspace: { id: "ws_known", name: "Main" },
	requestedBy: { id: OTHER.userId, name: OTHER.name },
	commands: ["dotnet test"],
	probe: false,
	files: { count: 2, bytes: 30, list: [{ path: "app/a.cs", size: 20 }], truncated: true, repos: [{ repo: "app", sha: "abc", count: 2, bytes: 30 }] },
	returns: "the log",
	maxOutputBytes: 1024,
	timeoutMinutes: 20,
	expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

describe("a remote run's prompt on this computer", () => {
	test("is shown once per run, answered with a choice that goes to the API, and goes away when answered elsewhere", () => {
		const c = new LocalControl(tmp());
		const shown: string[] = [];
		c.onApproval = (a) => shown.push(a.kind);
		const answers: string[] = [];
		const asked = c.askRemote(PREVIEW, (choice) => answers.push(choice));
		expect(c.askRemote(PREVIEW, (choice) => answers.push(`again ${choice}`)).id).toBe(asked.id);
		expect(shown).toEqual(["remote-run"]);
		expect(c.pending()).toEqual([expect.objectContaining({ kind: "remote-run", method: "remote.run", remoteRun: PREVIEW, requestedBy: OTHER })]);
		expect(c.answerRemote(asked.id, "project")).toBe(true);
		expect(answers).toEqual(["project"]);
		expect(c.answerRemote(asked.id, "deny")).toBe(false);
		expect(c.pending()).toEqual([]);

		c.askRemote({ ...PREVIEW, runId: "rrn_2" }, (choice) => answers.push(choice));
		expect(c.settleRemote("rrn_2")).toBe(true);
		expect(c.pending()).toEqual([]);
		expect(answers).toEqual(["project"]);
		c.close();
	});

	test("a live agent session asks the same way, shows its agent, model and task, and its answer is logged as a session", () => {
		const dir = tmp();
		const c = new LocalControl(dir);
		const session = { ...PREVIEW, runId: "rrn_s", commands: [], session: { chatId: "cht_1", agentId: "agt_1", agent: "Builder", model: "opus", task: "Build the installer" } };
		const answers: string[] = [];
		const asked = c.askRemote(session, (choice) => answers.push(choice));
		expect(c.pending()).toEqual([expect.objectContaining({ kind: "remote-run", method: "agent.session", remoteRun: expect.objectContaining({ session: session.session }) })]);
		expect(c.answerRemote(asked.id, "deny")).toBe(true);
		expect(answers).toEqual(["deny"]);
		expect(c.activity.read({ method: "agent.session" })).toEqual([expect.objectContaining({ outcome: "denied", workspaceId: "ws_known" })]);
		c.close();
	});
});

describe("local control", () => {
	test("a runner set up with the CLI keeps today's behaviour (`org`, nothing paused); leaving `org` keeps the workspaces already on the machine running", () => {
		const c = new LocalControl(tmp(), { knownWorkspaces: () => ["ws_old", "ws_agentlogin"] });
		expect(c.state()).toEqual({ level: "org", paused: false, waiting: [] });
		c.setLevel("approved");
		expect(c.details().approvedWorkspaces).toEqual(["ws_old"]);
		c.close();
	});

	test("an approved workspace is saved; a no or no answer fails with needs_owner_approval", async () => {
		const dir = tmp();
		const c = new LocalControl(dir, { approvalTimeoutMs: 50 });
		c.setLevel("approved");
		const seen: string[] = [];
		c.onApproval = (a) => seen.push(a.kind);

		const yes = c.check("workspace.provision", { workspaceId: "ws_a", orgId: "o", requestedBy: OTHER });
		expect(await peek(yes)).toBe("pending");
		const [pending] = c.pending();
		expect(pending).toMatchObject({ kind: "workspace", method: "workspace.provision", workspaceId: "ws_a", requestedBy: OTHER });
		// The same question again waits on the same answer.
		const again = c.check("workspace.provision", { workspaceId: "ws_a", orgId: "o" });
		expect(c.pending()).toHaveLength(1);
		expect(c.answer(pending!.id, true)).toBe(true);
		expect(await yes).toBe("approved");
		await again;
		expect(loadPersistedConfig(dir)?.control?.approvedWorkspaces).toContain("ws_a");
		expect(await c.check("workspace.provision", { workspaceId: "ws_a", orgId: "o" })).toBeUndefined();

		const no = c.check("workspace.provision", { workspaceId: "ws_b", orgId: "o" });
		c.answer(c.pending()[0]!.id, false);
		expect(await no.catch((e) => e)).toMatchObject({ code: CONTROL_ERRORS.needsApproval });

		const late = await c.check("workspace.provision", { workspaceId: "ws_c", orgId: "o" }).catch((e) => e);
		expect(late).toBeInstanceOf(RpcError);
		expect(late).toMatchObject({ code: CONTROL_ERRORS.needsApproval });
		expect(c.pending()).toHaveLength(0);
		expect(seen).toEqual(["workspace", "workspace", "workspace"]);
		c.close();
	});

	test("the level and Pause are saved, read back at the next start, and reported", () => {
		const dir = tmp();
		const reported: unknown[] = [];
		const c = new LocalControl(dir, { onChange: (s) => reported.push(s) });
		c.setLevel("ask");
		c.setPaused(true);
		expect(reported).toEqual([
			{ level: "ask", paused: false, waiting: [] },
			{ level: "ask", paused: true, waiting: [] },
		]);
		c.close();
		expect(new LocalControl(dir).state()).toEqual({ level: "ask", paused: true, waiting: [] });
	});

	test("a workspace waiting for the owner is reported while it waits, so the web app can say what setup waits on", async () => {
		const reported: unknown[] = [];
		const c = new LocalControl(tmp(), { approvalTimeoutMs: 1000 });
		c.setLevel("ask");
		c.onChange = (s) => reported.push(s.waiting);
		const provision = c.check("workspace.provision", { workspaceId: "ws_new", orgId: "o", requestedBy: OTHER });
		expect(c.state().waiting).toEqual(["ws_new"]);
		// A terminal waiting for the owner is not a workspace waiting: it is not reported.
		void c.check("pty.open", { workspaceId: "ws_new", requestedBy: OTHER }).catch(() => {});
		c.answer(c.pending().find((p) => p.kind === "workspace")!.id, true);
		await provision;
		expect(reported).toEqual([["ws_new"], []]);
		c.close();
	});

	test("no RPC method or stream the API can call changes local control", () => {
		const names = [...Object.keys(runnerMethods), ...Object.keys(runnerStreams)];
		expect(names.filter((n) => /control|pause|resume|approv|allowlist|owner/i.test(n))).toEqual([]);
	});

	test("`yard runner config set control` saves the level for a stopped runner and refuses an unknown one", async () => {
		const dir = tmp();
		expect(await setControlLevel(dir, "approved", async () => null)).toEqual({ ok: true, level: "approved", live: false });
		expect(loadPersistedConfig(dir)?.control?.level).toBe("approved");
		expect(await setControlLevel(dir, "everything", async () => null)).toMatchObject({ ok: false });
		// A running runner takes it through its socket.
		expect(await setControlLevel(dir, "ask", async () => ({ ok: true }))).toEqual({ ok: true, level: "ask", live: true });
	});
});

describe("the activity log", () => {
	test("keeps method, workspace, requester and outcome, never params", () => {
		const dir = tmp();
		const c = new LocalControl(dir);
		c.record("agent.turn", { workspaceId: "ws_a", requestedBy: OTHER, prompt: "SECRET-PROMPT", github: { token: "ghs_SECRET" } }, "ok");
		c.record("fs.write", { root: { workspaceId: "ws_a" }, path: "notes.md", content: "SECRET-FILE" }, "refused");
		c.activity.flush();
		const text = readFileSync(activityPath(dir), "utf8");
		expect(text).not.toContain("SECRET");
		const lines = text.trim().split("\n").map((l) => JSON.parse(l));
		expect(lines[0]).toEqual({ at: expect.any(String), method: "agent.turn", workspaceId: "ws_a", requestedBy: OTHER, outcome: "ok" });
		expect(lines[1]).toMatchObject({ method: "fs.write", workspaceId: "ws_a", requestedBy: null, outcome: "refused" });
		// Windows has no POSIX modes (a file reads as 0o666 whatever it was made with); the data directory's ACL guards it there.
		if (process.platform !== "win32") expect(statSync(activityPath(dir)).mode & 0o777).toBe(0o600);
		expect(c.activity.read({ limit: 1 })[0]?.method).toBe("fs.write");
		c.close();
	});

	test("moves a full file aside", () => {
		const dir = tmp();
		const log = new ActivityLog(dir, { maxBytes: 300 });
		for (let i = 0; i < 10; i++) {
			log.append({ at: new Date().toISOString(), method: `m${i}`, workspaceId: null, requestedBy: null, outcome: "ok" });
			log.flush();
		}
		expect(existsSync(activityPath(dir).replace(".jsonl", ".1.jsonl"))).toBe(true);
		expect(statSync(activityPath(dir)).size).toBeLessThanOrEqual(300);
		log.close();
	});
});

describe("local control in a running runner", () => {
	let t: TestRunner | null = null;
	afterEach(async () => {
		await t?.stop();
		t = null;
	});

	test("provisioning waits for the owner, a paused runner refuses work but serves files, and every call is logged", async () => {
		const dir = tmp();
		updatePersistedConfig(dir, { control: { level: "approved", paused: false, approvedWorkspaces: [], blockedWorkspaces: [], owner: OWNER } });
		const control = new LocalControl(dir);
		t = createTestRunner({}, { control });

		const provision = t.call("workspace.provision", { workspaceId: "ws_desk", orgId: "org_a", requestedBy: OTHER });
		expect(await peek(provision)).toBe("pending");
		control.answer(control.pending()[0]!.id, true);
		// Past the gate the workspace is made for real. On Windows the test runner's process driver has no Git Bash set
		// up, so making it fails there after the approval: what is under test is that the owner's answer let it through.
		const windows = process.platform === "win32";
		const provisioned = await provision.catch((e: unknown) => e);
		if (windows) expect(provisioned).not.toMatchObject({ code: CONTROL_ERRORS.needsApproval });
		else expect((provisioned as { home?: string }).home).toBeTruthy();

		control.setPaused(true);
		expect(await t.call("box.ensure", { workspaceId: "ws_desk" }).catch((e) => e)).toMatchObject({ code: CONTROL_ERRORS.paused });
		expect(await t.call("fs.list", { root: { workspaceId: "ws_desk", scope: "workspace" }, path: "" }).catch((e) => e)).not.toMatchObject({ code: CONTROL_ERRORS.paused });
		expect((await t.runner.registry.dispatch("runner.info", {}).then((i) => (i as { control?: unknown }).control))).toEqual({ level: "approved", paused: true, waiting: [] });

		const outcomes = control.activity.read().map((e) => `${e.method}:${e.outcome}`);
		expect(outcomes).toContain(windows ? "workspace.provision:error" : "workspace.provision:approved");
		expect(outcomes).toContain("box.ensure:refused");
		control.close();
		// Making the workspace for real takes well under a second on Linux but brushes past Bun's 5 s default on Windows.
	}, 30_000);
});

describe("the control socket", () => {
	test("answers only with the key, from an owner-only socket", async () => {
		if (process.platform === "win32") return;
		const dir = tmp();
		const control = new LocalControl(dir);
		const socket = new ControlSocket(dir, control, () => ({ connected: true }));
		await socket.listen();
		try {
			expect(statSync(socket.path).mode & 0o777).toBe(0o600);
			expect(statSync(controlKeyPath(dir)).mode & 0o777).toBe(0o600);
			expect(await controlRequest(dir, { op: "status" })).toMatchObject({ ok: true, result: { connected: true, control: { level: "org", paused: false }, pending: 0 } });

			// Without the key: refused, whatever it asks.
			const { connect } = await import("node:net");
			const refused = await new Promise<string>((resolve) => {
				const s = connect(socket.path);
				let out = "";
				s.on("connect", () => s.write(`${JSON.stringify({ id: 1, key: "wrong", op: "pause" })}\n`));
				s.on("data", (d) => (out += d));
				s.on("close", () => resolve(out));
			});
			expect(JSON.parse(refused)).toMatchObject({ ok: false, error: "forbidden" });
			expect(control.state().paused).toBe(false);

			expect(await controlRequest(dir, { op: "pause" })).toMatchObject({ ok: true, result: { paused: true } });
			expect(await controlRequest(dir, { op: "level", level: "approved" })).toMatchObject({ ok: true, result: { level: "approved" } });
			expect(await controlRequest(dir, { op: "resume" })).toMatchObject({ ok: true, result: { paused: false } });
			const wait = control.check("pty.open", { workspaceId: "ws_known", terminalId: "t", requestedBy: OTHER });
			const listed = (await controlRequest(dir, { op: "approvals" }))?.result as { pending: { id: string }[] };
			expect(listed.pending).toHaveLength(1);
			expect(await controlRequest(dir, { op: "answer", approvalId: listed.pending[0]!.id, approve: true })).toMatchObject({ ok: true });
			expect(await wait).toBe("approved");
			// A remote run's prompt is answered with a choice.
			let chose = "";
			const remote = control.askRemote(PREVIEW, (choice) => (chose = choice));
			expect(await controlRequest(dir, { op: "answer", approvalId: remote.id, approve: false, choice: "once" })).toMatchObject({ ok: true });
			expect(chose).toBe("once");
		} finally {
			socket.close();
			control.close();
		}
		expect(existsSync(controlKeyPath(dir))).toBe(false);
		expect(await controlRequest(dir, { op: "status" })).toBeNull();
	});
});
