import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "./driver.ts";
import { existingCwd, ProcessDriver } from "./process.ts";

/*
 * A command started in a folder that is not there: libuv says "ENOENT … uv_spawn '<program>'", blaming a program that
 * is installed (a Windows worktree made in the wrong place failed setup that way). The driver names the folder instead.
 */
const home = mkdtempSync(join(tmpdir(), "yard-cwd-"));
const spec: BoxSpec = { id: "ws-cwd", kind: "workspace", workspaceId: "ws_cwd", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(home, "run"), gpu: false, env: {}, limits: {} };

describe("the folder a command starts in", () => {
	test("an existing folder is used as it is", () => {
		expect(existingCwd(home, "git")).toBe(home);
	});

	test("a missing folder is named, with the program", () => {
		const missing = join(home, "project", "repo");
		expect(() => existingCwd(missing, "C:\\Program Files\\Git\\bin\\git.exe")).toThrow(`the folder ${missing} does not exist (running C:\\Program Files\\Git\\bin\\git.exe)`);
	});

	test("the process driver says so instead of ENOENT on the program", () => {
		const driver = new ProcessDriver(true);
		const missing = join(home, "nowhere");
		expect(() => driver.exec(spec, ["git", "status"], { cwd: missing })).toThrow(`the folder ${missing} does not exist (running git)`);
	});
});
