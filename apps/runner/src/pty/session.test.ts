import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { PtyServerChunk } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { PtySession } from "./session.ts";

function setup() {
	const base = mkdtempSync(join(tmpdir(), "yard-pty-"));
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
});
