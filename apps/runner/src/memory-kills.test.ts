import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat, ChatMessage, TestRun } from "@yard/shared/contract";
import { runInBox } from "./box/driver.ts";
import { listTaggedProcesses } from "./agent/background.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until, plainChat } from "./testing/stack.ts";

/**
 * A command killed for memory in a box, end to end with the process driver's stand-in cgroup: the box's hook names
 * it in the command's output, the runner reports `box.oom`, the chat of the turn running in that box gets one line
 * (and nobody else's chat does), and the next turn's prompt carries it. And an agent CLI that exits 137 is said to be
 * killed for memory only when it was.
 */

let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };

const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const say = (who: Person, chatId: string, text: string) => who.request(`/v1/chats/${chatId}/messages`, { json: { text } });
const lastAgent = (chat: Chat): ChatMessage => chat.messages.filter((m) => m.role === "agent").at(-1)!;
const memoryLines = (chat: Chat) => chat.messages.filter((m) => m.role === "system" && m.memory);
async function settled(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, ms, "the turn to end");
	return chatOf(who, chatId);
}

/** A bash command that raises the stand-in cgroup's kill count and dies as the killed command would. */
const KILLED = `bash -c 'n=$(sed -n "s/^oom_kill //p" "$YARD_OOM_CGROUP/memory.events"); printf "oom 1\\noom_kill %d\\n" $((n + 1)) > "$YARD_OOM_CGROUP/memory.events"; exit 137'`;

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId, undefined, { RUNNER_OOM_POLL_MS: "100" });
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
const releases: (() => void)[] = [];
afterAll(async () => {
	for (const release of releases) release();
	await stack.stop();
});

describe("memory kills", () => {
	let chatId: string;

	test("a command killed during a turn: named in its output, one line in that turn's chat only, kept, and told to the next turn", async () => {
		// Hannah wrote in her own chat of the same workspace: a box's recent chats would include hers.
		const theirs = (await plainChat<Chat>(hannah, wsId)).id;
		await say(hannah, theirs, "@@say hello");
		await settled(hannah, theirs);

		chatId = (await plainChat<Chat>(alex, wsId)).id;
		await say(alex, chatId, `@@run ${KILLED}\n@@sleep 1500\n@@say carried on`);
		const after = await settled(alex, chatId);

		// The command's own output names the kill (yard-oom.sh), so the agent saw it in the tool result.
		const step = lastAgent(after).activity.find((a) => a.kind === "run");
		expect(JSON.stringify(step)).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB). Run the tests in smaller batches or one file at a time.");

		const lines = memoryLines(after);
		expect(lines).toHaveLength(1);
		expect(lines[0]!.memory).toEqual({ command: expect.stringContaining("exit 137"), limitBytes: 268435456, peakBytes: 268431360 });
		expect(lines[0]!.text).toMatch(/^`n=\$\(sed .*exit 137` was killed: the box hit its 256 MB memory limit \(peak 256 MB\)\.$/);
		// Posted while the turn ran, so before its reply.
		expect(after.messages.indexOf(lines[0]!)).toBeLessThan(after.messages.indexOf(lastAgent(after)));
		expect(memoryLines(await chatOf(hannah, theirs))).toHaveLength(0);

		const kept = (await stack.api.deps.db.query.boxOomKill.findMany()).filter((k) => k.workspaceId === wsId);
		expect(kept).toEqual([expect.objectContaining({ containerId: null, command: expect.stringContaining("exit 137"), limitBytes: 268435456, peakBytes: 268431360 })]);

		// The next turn's prompt carries the line, as Yard's.
		await say(alex, chatId, "@@history");
		const next = await settled(alex, chatId);
		expect(lastAgent(next).text).toContain("Yard:");
		expect(lastAgent(next).text).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB).");
	}, 90_000);

	test("an exit 137 from kill -9 names no memory: its output says it was a signal from inside the box, the chat says nothing", async () => {
		await say(alex, chatId, "@@run bash -c 'sleep 30 & kill -9 $!; wait $!'\n@@sleep 800\n@@say ok");
		const after = await settled(alex, chatId);
		const activity = JSON.stringify(lastAgent(after).activity);
		expect(activity).toContain("was killed by a signal from inside the box (not memory, not Yard)");
		expect(activity).not.toContain("memory limit");
		expect(memoryLines(after)).toHaveLength(1);
	}, 60_000);

	test("the agent CLI killed for memory says so with limit and peak; killed otherwise it does not mention memory", async () => {
		await say(alex, chatId, "@@say starting\n@@oom");
		const oom = await settled(alex, chatId);
		expect(lastAgent(oom).error?.message).toBe("The agent was killed: the box hit its 256 MB memory limit (peak 256 MB).");
		// The turn's error said it: no second line about "a process in the box".
		await Bun.sleep(1500);
		expect(memoryLines(await chatOf(alex, chatId))).toHaveLength(1);

		await say(alex, chatId, "@@say starting\n@@sigkill");
		const killed = await settled(alex, chatId);
		expect(lastAgent(killed).error?.message).toBe("The agent was stopped or killed (exit 137), not for lack of memory.");
	}, 60_000);
});

describe("kills that are not for memory", () => {
	test("work a turn left, stopped by the runner when the next turn starts: its own output says Yard stopped it and why, and only that chat is told", async () => {
		const theirs = (await plainChat<Chat>(hannah, wsId)).id;
		await say(hannah, theirs, "@@say hello");
		await settled(hannah, theirs);
		const before = (await chatOf(hannah, theirs)).messages.length;

		const mine = (await plainChat<Chat>(alex, wsId)).id;
		// A shell with a command under it, left running when the turn ended (a workspace chat's leftovers are not followed).
		await say(alex, mine, "@@bg bash -c 'sleep 44.5 && echo done'\n@@say Left it running.");
		await settled(alex, mine);
		const r = runner.test.runner;
		const spec = await r.boxes.ensure(r.boxes.spec(r.account(wsId), null));
		const running = async () => (await listTaggedProcesses(r.driver, spec)).some((p) => p.args.includes("sleep 44.5"));
		expect(await running()).toBe(true);

		await say(alex, mine, "@@say Next.");
		const after = await settled(alex, mine);
		expect(await running()).toBe(false);
		const line = after.messages.find((m) => m.role === "system" && m.text.startsWith("Stopped 1 process left from the previous session"));
		expect(line?.text).toContain("sleep 44.5");

		// The shell's hook read the runner's record: the command's own output names who stopped it, and why.
		const logs = findLogs(spec.home).map((file) => readFileSync(file, "utf8")).filter((text) => text.includes("sleep 44.5"));
		expect(logs).toEqual([expect.stringContaining("was stopped by Yard: an earlier session left it running, and a new turn started in this box.")]);
		// It never got to `echo done`.
		expect(logs[0]!.split("\n")).not.toContain("done");
		expect((await chatOf(hannah, theirs)).messages.length).toBe(before);
	}, 90_000);
});

describe("a check started with yard run in the background", () => {
	test("outlives the shell that started it and the next turn, and its end is reported", async () => {
		const yard = join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts");
		const r = runner.test.runner;
		const spec = await r.boxes.ensure(r.boxes.spec(r.account(wsId), null));
		const ended: TestRun[] = [];
		stack.api.deps.testRuns.changed.push((ws, _containerId, _runs, run) => {
			if (ws === wsId && run.state !== "running") ended.push(run);
		});
		try {
			const mine = (await plainChat<Chat>(alex, wsId)).id;
			await say(alex, mine, `@@bg bun ${yard} run -- sh -c 'sleep 4.5 && echo "ok 1 - outlived"'\n@@say Started the check.`);
			await settled(alex, mine);
			const tagged = async () => listTaggedProcesses(r.driver, spec);
			await until(async () => (await tagged()).some((p) => p.args.includes("--supervise")), 10_000, "the supervisor");

			// The agent's shell is ended (a CLI ending its background shells does this): `yard run` goes, the check does not.
			const follower = (await tagged()).find((p) => p.args.includes(" run -- sh -c") && !p.args.includes("--supervise"))!;
			process.kill(follower.pid, "SIGTERM");
			await until(async () => !(await tagged()).some((p) => p.pid === follower.pid), 10_000, "the follower to go");
			expect((await tagged()).some((p) => p.args.includes("--supervise"))).toBe(true);

			// The next turn does not stop it either.
			await say(alex, mine, "@@say Next.");
			const after = await settled(alex, mine);
			expect(after.messages.some((m) => m.role === "system" && m.text.startsWith("Stopped") && m.text.includes("outlived"))).toBe(false);
			expect((await tagged()).some((p) => p.args.includes("--supervise"))).toBe(true);

			// Followed while something holds the box, as a turn or terminal does: its end reaches the API.
			releases.push(r.testRuns.hold(spec));
			await until(async () => ended.some((run) => run.command.includes("outlived")), 20_000, "the check's end");
			expect(ended.find((run) => run.command.includes("outlived"))).toMatchObject({ state: "passed", passed: 1, exitCode: 0 });
		} finally {
			stack.api.deps.testRuns.changed.pop();
		}
	}, 90_000);
});

describe("a box that ends without the runner stopping it", () => {
	test("is told once, in the chat of the turn running there, and in nobody else's", async () => {
		const theirs = (await plainChat<Chat>(hannah, wsId)).id;
		await say(hannah, theirs, "@@say hello");
		await settled(hannah, theirs);
		const before = (await chatOf(hannah, theirs)).messages.length;

		const r = runner.test.runner;
		const spec = await r.boxes.ensure(r.boxes.spec(r.account(wsId), null));
		const mine = (await plainChat<Chat>(alex, wsId)).id;
		await say(alex, mine, "@@sleep 3000\n@@say Still here.");
		await until(async () => r.turns.turnIn(spec.id) !== null, 10_000, "the turn to run in the box");
		// What `docker events` prints when the host's OOM killer or a `docker kill` ends a box's container.
		const die = JSON.stringify({ status: "die", Action: "die", Type: "container", time: Math.floor(Date.now() / 1000), Actor: { Attributes: { exitCode: "137", "yard.box": spec.id } } });
		expect(await r.exits.feed(die)).toMatchObject({ workspaceId: wsId, exitCode: 137, turnId: expect.any(String) });
		await r.exits.feed(die);
		const after = await settled(alex, mine);
		const lines = after.messages.filter((m) => m.role === "system" && m.text.startsWith("The box stopped unexpectedly"));
		expect(lines.map((m) => m.text)).toEqual(["The box stopped unexpectedly: its main process was killed (SIGKILL), not by Yard. Everything running in it ended; Yard starts it again when it is next needed."]);
		expect((await chatOf(hannah, theirs)).messages.length).toBe(before);

		// One the runner stopped itself is no news.
		await r.boxes.stop(spec.id, { by: "system" });
		expect(await r.exits.feed(die)).toBeNull();
	}, 60_000);
});

/** The output files of the scripted agent's background commands (`.yard/bg/<n>.log` where it ran). */
function findLogs(root: string): string[] {
	const out: string[] = [];
	const walk = (dir: string, depth: number) => {
		if (depth > 6) return;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory() && !entry.isSymbolicLink() && entry.name !== "node_modules" && entry.name !== ".git") walk(path, depth + 1);
			else if (entry.isFile() && dir.endsWith(join(".yard", "bg")) && entry.name.endsWith(".log")) out.push(path);
		}
	};
	walk(root, 0);
	return out;
}

describe("memory kills while the link is down", () => {
	test("a kill seen while the runner is offline reaches the chat once it is back", async () => {
		const r = runner.test.runner;
		const chatId = (await plainChat<Chat>(alex, wsId)).id;
		// Past the window in which a new line would only rewrite the last one.
		await Bun.sleep(10_500);
		const before = memoryLines(await chatOf(alex, chatId)).length;
		const spec = await r.boxes.ensure(r.boxes.spec(r.account(wsId), null));
		r.link!.stop();
		try {
			expect((await runInBox(r.driver, spec, ["bash", "-c", KILLED.slice("bash -c '".length, -1)])).code).toBe(137);
			// The watcher took the record out of the box while nobody could hear it.
			await until(async () => existsSync(join(spec.runDir, "oom")) && readdirSync(join(spec.runDir, "oom")).length === 0, 5_000, "the record to be taken");
			await Bun.sleep(300);
		} finally {
			r.link!.start();
		}
		await r.link!.waitUntilConnected(10_000);
		await until(async () => memoryLines(await chatOf(alex, chatId)).length === before + 1, 10_000, "the kill to reach the chat");
	}, 60_000);
});

describe("check runs borrow memory (yard run --memory)", () => {
	const yard = join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts");
	/** The real `yard run` in the workspace's box, with the session a terminal gets; it prints the box's memory.max. */
	async function run(...flags: string[]) {
		const r = runner.test.runner;
		const spec = await r.boxes.ensure(r.boxes.spec(r.account(wsId), null));
		releases.push(r.boxCli.hold(spec));
		mkdirSync(join(spec.runDir, "cli"), { recursive: true });
		// A terminal's session holds only while the terminal it names is open.
		stack.api.deps.terminals.add({ id: "trm_test", workspaceId: wsId, container: null, runnerId: "", title: "test", userId: alex.id, shared: false });
		const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "terminal", ref: "trm_test", ttlMs: 60_000 });
		const cgroup = join(spec.runDir, "cgroup");
		const proc = Bun.spawn(["bun", yard, "run", ...flags, "--", "cat", join(cgroup, "memory.max")], { env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: spec.runDir }, stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { code, during: Number(stdout.trim()), after: Number(readFileSync(join(cgroup, "memory.max"), "utf8").trim()), stderr };
	}
	const GB = 1024 ** 3;

	test("without a memory limit there is nothing to borrow: it says so and runs", async () => {
		const res = await run("--memory");
		expect(res.code).toBe(0);
		expect(res.stderr).toContain("This workspace's containers have no memory limit: the command can use what the machine has.");
		expect(res.stderr).not.toContain("does not let check runs borrow memory");
		expect(res.during).toBe(res.after);
	}, 30_000);

	test("with a limit but no allowance: the command runs at the normal limit and says why", async () => {
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: 1024 } } });
		const res = await run("--memory");
		expect(res.code).toBe(0);
		expect(res.stderr).toContain("does not let check runs borrow memory");
		expect(res.during).toBe(res.after);
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: null } } });
	}, 30_000);

	test("with “check runs may use up to” set, memory.max is raised while the command runs and put back after; more than allowed is refused", async () => {
		// At least the memory limit, and only with one.
		const below = await alex.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: 1024, checkMemoryMb: 512 } } });
		expect([below.status, ((await below.json()) as { code: string }).code]).toEqual([400, "check_memory_below_limit"]);
		const saved = await alex.json<{ limits: unknown }>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: 1024, checkMemoryMb: 3072 } } });
		expect(saved.limits).toEqual({ cpus: null, memoryMb: 1024, shmMb: null, checkMemoryMb: 3072 });
		// A changed limit applies from the box's next start.
		await runner.test.call("workspace.stopBoxes", { workspaceId: wsId, force: true });

		const res = await run("--memory");
		expect(res.stderr).toContain("The box may use up to 3 GB while this runs.");
		expect([res.code, res.during, res.after]).toEqual([0, 3 * GB, 1 * GB]);

		const smaller = await run("--memory", "2g");
		expect([smaller.during, smaller.after]).toEqual([2 * GB, 1 * GB]);

		const tooMuch = await run("--memory", "8g");
		expect(tooMuch.stderr).toContain("Check runs in this workspace may use up to 3 GB. Running at the normal limit.");
		expect([tooMuch.code, tooMuch.during]).toEqual([0, 1 * GB]);

		// Taking the memory limit away takes the setting with it.
		const cleared = await alex.json<{ limits: unknown }>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: null } } });
		expect(cleared.limits).toEqual({ cpus: null, memoryMb: null, shmMb: null, checkMemoryMb: null });
	}, 60_000);
});
