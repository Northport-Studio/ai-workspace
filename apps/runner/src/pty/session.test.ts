import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { PtyServerChunk } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { PtyRegistry, PtySession } from "./session.ts";

function setup() {
	const base = tempDir("yard-pty-");
	const home = join(base, "home");
	const runDir = join(base, "run");
	mkdirSync(home);
	mkdirSync(runDir);
	const spec: BoxSpec = { id: "ws-t", kind: "workspace", workspaceId: "ws_t", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir, gpu: false, env: {}, limits: {} };
	return { driver: new ProcessDriver(true), spec, home };
}

const decode = (chunks: PtyServerChunk[]) =>
	chunks
		.filter((c) => c.type === "output")
		.map((c) => Buffer.from((c as { data: string }).data, "base64").toString("utf8"))
		.join("");

async function until(check: () => boolean, ms = 8000): Promise<void> {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > ms) throw new Error("timed out");
		await Bun.sleep(25);
	}
}

describe("pty session", () => {
	test("runs a shell on a real terminal, resizes it, and replays output on reattach", async () => {
		const { driver, spec, home } = setup();
		const session = new PtySession("t1", driver, spec, home);
		const seen: PtyServerChunk[] = [];
		session.start(80, 24, ["sh"]);
		const detach = session.attach((c) => seen.push(c));

		session.write("tty >/dev/null && echo IS_A_TTY; stty size\n");
		await until(() => decode(seen).includes("IS_A_TTY") && decode(seen).includes("24 80"));

		session.resize(120, 40);
		await Bun.sleep(150);
		session.write("stty size\n");
		await until(() => decode(seen).includes("40 120"));

		session.write("pwd\n");
		await until(() => decode(seen).includes(home));

		detach();
		const replay: PtyServerChunk[] = [];
		const detach2 = session.attach((c) => replay.push(c));
		expect(decode(replay)).toContain("IS_A_TTY");

		session.write("exit 3\n");
		await until(() => session.exited);
		expect(session.exitCode).toBe(3);
		detach2();
	});

	test("the prompt names the person and the workspace, not the POSIX account and the container", async () => {
		const { driver, spec, home } = setup();
		const session = new PtySession("t-label", driver, spec, home, { user: "alex-kim", host: "asset-library" });
		const seen: PtyServerChunk[] = [];
		session.start(80, 24, ["bash", "--norc", "--noprofile", "-i"]);
		session.attach((c) => seen.push(c));
		session.write("true\n");
		await until(() => decode(seen).includes("alex-kim@asset-library"));
		session.write("exit\n");
		await until(() => session.exited);
	});

	test("a shell opened on one repo's worktree starts there (the code view's terminal)", async () => {
		const { driver, spec, home } = setup();
		const worktree = join(home, "two-repos", "beacon");
		mkdirSync(worktree, { recursive: true });
		const session = new PtySession("t-wt", driver, spec, worktree);
		const seen: PtyServerChunk[] = [];
		session.start(80, 24, ["sh"]);
		session.attach((c) => seen.push(c));
		session.write("pwd\n");
		await until(() => decode(seen).includes(worktree));
		session.write("exit\n");
		await until(() => session.exited);
	});
});

describe("closing a terminal on purpose", () => {
	const alive = (pid: number) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};

	test("ends what its shell left running, setsid and nohup included; the idle reaper's kill does not", async () => {
		const { driver, spec, home } = setup();
		const registry = new PtyRegistry();
		const started = async (id: string) => {
			const session = registry.open(id, driver, spec, home, 80, 24, () => {});
			const seen: PtyServerChunk[] = [];
			session.attach((c) => seen.push(c));
			// Each writes its own pid: `setsid` forks when the job is already a group leader, so `$!` would name the wrong one.
			session.write(`setsid sh -c 'echo $$ > ${id}.setsid; exec sleep 301' & nohup sh -c 'echo $$ > ${id}.nohup; exec sleep 302' >/dev/null 2>&1 &\n`);
			const pid = (kind: string) => Number(readFileSync(join(home, `${id}.${kind}`), "utf8").trim() || "0");
			await until(() => existsSync(join(home, `${id}.setsid`)) && existsSync(join(home, `${id}.nohup`)) && pid("setsid") > 0 && pid("nohup") > 0);
			return { session, pids: [pid("setsid"), pid("nohup")] };
		};

		const closed = await started("t-close");
		expect(closed.pids.every(alive)).toBe(true);
		registry.close("t-close");
		await until(() => !closed.pids.some(alive), 5000);

		// The reaper (nobody attached for five minutes) only ends the shell, as before.
		const reaped = await started("t-reap");
		reaped.session.kill();
		await until(() => reaped.session.exited, 5000);
		expect(reaped.pids.every(alive)).toBe(true);
		for (const pid of reaped.pids) process.kill(pid, "SIGKILL");
	}, 20_000);
});
